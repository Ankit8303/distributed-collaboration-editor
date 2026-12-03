import { localDb } from "./local_db";
import { getLocalUser } from "./local_user";

const REMOTE_TIMEOUT_MS = 4500;

function withTimeout(promise, ms = REMOTE_TIMEOUT_MS) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Remote DB timeout")), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function replayOps(client, tableName, ops) {
  let query = client.from(tableName);
  for (const op of ops) {
    query = query[op.method](...op.args);
  }
  return query;
}

function cacheRemoteRows(tableName, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const withId = rows.filter((r) => r && r.id);
  if (withId.length === 0) return;
  try {
    localDb.from(tableName).upsert(withId, { onConflict: "id" }).then(() => {}).catch(() => {});
  } catch {
    // ignore local cache write errors
  }
}

export function createHybridClient(remoteClient = null) {
  function createHybridQueryBuilder(tableName) {
    const ops = [];
    let action = "select";
    let payload = null;
    let upsertOptions = {};
    let expectSingle = null;
    let selectedAfterWrite = false;

    async function execute() {
      const localRes = await replayOps(localDb, tableName, ops);

      if (!remoteClient) {
        return localRes;
      }

      if (action === "select") {
        try {
          const remoteRes = await withTimeout(replayOps(remoteClient, tableName, ops));
          if (!remoteRes.error) {
            if (expectSingle) {
              if (remoteRes.data) {
                cacheRemoteRows(tableName, [remoteRes.data]);
                return remoteRes;
              }
              return localRes?.data ? localRes : remoteRes;
            }
            if (Array.isArray(remoteRes.data) && remoteRes.data.length > 0) {
              cacheRemoteRows(tableName, remoteRes.data);
              return remoteRes;
            }
            return localRes?.data?.length > 0 ? localRes : remoteRes;
          }
        } catch {
          // Fall back to localDb if offline or remote RLS not migrated yet
        }
        return localRes;
      }

      if (action === "insert") {
        if (localRes.error) return localRes;
        const insertedRows = Array.isArray(localRes.data)
          ? localRes.data
          : localRes.data
          ? [localRes.data]
          : Array.isArray(payload)
          ? payload
          : [payload];

        try {
          let remoteQuery = remoteClient.from(tableName).upsert(insertedRows, { onConflict: "id" });
          if (selectedAfterWrite) {
            remoteQuery = remoteQuery.select();
          }
          await withTimeout(remoteQuery);
        } catch {
          // Keep local write even if remote fails/offline
        }
        return localRes;
      }

      if (action === "upsert") {
        if (localRes.error) return localRes;
        const rows = Array.isArray(localRes.data)
          ? localRes.data
          : localRes.data
          ? [localRes.data]
          : Array.isArray(payload)
          ? payload
          : [payload];

        try {
          let remoteQuery = remoteClient.from(tableName).upsert(rows, upsertOptions);
          if (selectedAfterWrite) {
            remoteQuery = remoteQuery.select();
          }
          await withTimeout(remoteQuery);
        } catch {
          // Keep local write even if remote fails/offline
        }
        return localRes;
      }

      if (action === "update" || action === "delete") {
        try {
          await withTimeout(replayOps(remoteClient, tableName, ops));
        } catch {
          // Keep local write even if remote fails/offline
        }
        return localRes;
      }

      return localRes;
    }

    const builder = {
      select(...args) {
        if (action !== "select") {
          selectedAfterWrite = true;
        }
        ops.push({ method: "select", args });
        return builder;
      },
      insert(data) {
        action = "insert";
        payload = data;
        ops.push({ method: "insert", args: [data] });
        return builder;
      },
      update(data) {
        action = "update";
        payload = data;
        ops.push({ method: "update", args: [data] });
        return builder;
      },
      upsert(data, opts = {}) {
        action = "upsert";
        payload = data;
        upsertOptions = opts || {};
        ops.push({ method: "upsert", args: [data, opts] });
        return builder;
      },
      delete() {
        action = "delete";
        ops.push({ method: "delete", args: [] });
        return builder;
      },
      eq(...args) {
        ops.push({ method: "eq", args });
        return builder;
      },
      neq(...args) {
        ops.push({ method: "neq", args });
        return builder;
      },
      in(...args) {
        ops.push({ method: "in", args });
        return builder;
      },
      is(...args) {
        ops.push({ method: "is", args });
        return builder;
      },
      not(...args) {
        ops.push({ method: "not", args });
        return builder;
      },
      ilike(...args) {
        ops.push({ method: "ilike", args });
        return builder;
      },
      filter(...args) {
        ops.push({ method: "filter", args });
        return builder;
      },
      order(...args) {
        ops.push({ method: "order", args });
        return builder;
      },
      limit(...args) {
        ops.push({ method: "limit", args });
        return builder;
      },
      range(...args) {
        ops.push({ method: "range", args });
        return builder;
      },
      single() {
        expectSingle = "single";
        ops.push({ method: "single", args: [] });
        return execute();
      },
      maybeSingle() {
        expectSingle = "maybeSingle";
        ops.push({ method: "maybeSingle", args: [] });
        return execute();
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
      catch(reject) {
        return execute().catch(reject);
      },
    };

    return builder;
  }

  return {
    from(tableName) {
      return createHybridQueryBuilder(tableName);
    },

    async rpc(fnName, params = {}) {
      if (fnName === "accept_document_invitation" && remoteClient) {
        const token = params.p_token || params.token;
        try {
          const { data: remoteInvite, error: remoteErr } = await withTimeout(
            remoteClient
              .from("document_invitations")
              .select("id, document_id, role, revoked_at, expires_at")
              .eq("token", token)
              .maybeSingle()
          );

          if (!remoteErr && remoteInvite) {
            if (remoteInvite.revoked_at) {
              return {
                data: { ok: false, error: "This invitation link has been revoked." },
                error: null,
              };
            }
            if (remoteInvite.expires_at && Date.parse(remoteInvite.expires_at) <= Date.now()) {
              return {
                data: { ok: false, error: "Invitation link has expired." },
                error: null,
              };
            }
            // Cache locally so localDb accept flow succeeds and updates collaborators
            await localDb.from("document_invitations").upsert(
              {
                id: remoteInvite.id,
                document_id: remoteInvite.document_id,
                token,
                role: remoteInvite.role,
                revoked_at: remoteInvite.revoked_at,
                expires_at: remoteInvite.expires_at,
                created_by: getLocalUser().id,
              },
              { onConflict: "id" }
            );
          }
        } catch {
          // Fall back to localDb / self-contained token decode
        }
      }

      return localDb.rpc(fnName, params);
    },

    storage: {
      from(bucket) {
        return {
          async upload(filePath, file, options) {
            if (remoteClient?.storage) {
              try {
                const res = await withTimeout(
                  remoteClient.storage.from(bucket).upload(filePath, file, options)
                );
                if (!res.error) return res;
              } catch {
                // Fall back to local storage
              }
            }
            return localDb.storage.from(bucket).upload(filePath, file, options);
          },
          getPublicUrl(filePath) {
            const localResult = localDb.storage.from(bucket).getPublicUrl(filePath);
            if (localResult?.data?.publicUrl) {
              return localResult;
            }
            if (remoteClient?.storage) {
              return remoteClient.storage.from(bucket).getPublicUrl(filePath);
            }
            return localResult;
          },
        };
      },
    },

    channel(name, options) {
      if (remoteClient && options?.config?.broadcast) {
        return remoteClient.channel(name, options);
      }
      return localDb.channel(name, options);
    },

    removeChannel(channel) {
      if (channel?._isLocalChannel || !remoteClient) {
        return localDb.removeChannel(channel);
      }
      return remoteClient.removeChannel(channel);
    },
  };
}
