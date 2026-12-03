import { getLocalUser } from "./local_user";
import { decodeInviteToken } from "../utils/inviteToken";

const DB_STORAGE_KEY = "codraft-local-db-v1";
const STORAGE_BUCKETS_KEY = "codraft-local-storage-v1";

function generateId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function loadDb() {
  const db = readStore(DB_STORAGE_KEY, {});
  const userId = getLocalUser().id;
  let migrated = false;
  ["documents", "workspaces", "document_favorites", "document_views", "notifications"].forEach((tbl) => {
    if (!Array.isArray(db[tbl])) return;
    db[tbl] = db[tbl].map((row) => {
      if (row?.owner_id === "local-user") {
        migrated = true;
        return { ...row, owner_id: userId };
      }
      if (row?.user_id === "local-user") {
        migrated = true;
        return { ...row, user_id: userId };
      }
      if (row?.recipient_id === "local-user") {
        migrated = true;
        return { ...row, recipient_id: userId };
      }
      return row;
    });
  });
  if (migrated) saveDb(db);
  return db;
}

function saveDb(db) {
  writeStore(DB_STORAGE_KEY, db);
}

function getTable(db, tableName) {
  return Array.isArray(db[tableName]) ? db[tableName] : [];
}

function parseInFilterList(rawValue) {
  const inner = String(rawValue || "").trim().replace(/^\(/, "").replace(/\)$/, "");
  if (!inner) return [];
  return inner
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function matchesFilter(row, filter) {
  const value = row?.[filter.column];
  switch (filter.type) {
    case "eq":
      return value === filter.value;
    case "neq":
      return value !== filter.value;
    case "in":
      return Array.isArray(filter.value) && filter.value.includes(value);
    case "is":
      return filter.value === null ? value === null || value === undefined : value === filter.value;
    case "not":
      if (filter.op === "is" && filter.value === null) {
        return value !== null && value !== undefined;
      }
      return value !== filter.value;
    case "ilike": {
      const pattern = String(filter.value || "")
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/%/g, ".*");
      return new RegExp(`^${pattern}$`, "i").test(String(value || ""));
    }
    default:
      return true;
  }
}

function applyModifiers(rows, state) {
  let result = rows.filter((row) => state.filters.every((f) => matchesFilter(row, f)));

  if (state.orderBy) {
    const { column, ascending } = state.orderBy;
    result = [...result].sort((a, b) => {
      const av = a?.[column];
      const bv = b?.[column];
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const cmp = av < bv ? -1 : 1;
      return ascending ? cmp : -cmp;
    });
  }

  if (state.rangeFrom !== null && state.rangeTo !== null) {
    result = result.slice(state.rangeFrom, state.rangeTo + 1);
  } else if (typeof state.limitCount === "number") {
    result = result.slice(0, state.limitCount);
  }

  return result;
}

function createQueryBuilder(tableName) {
  const state = {
    action: "select",
    payload: null,
    upsertConflict: null,
    filters: [],
    orderBy: null,
    limitCount: null,
    rangeFrom: null,
    rangeTo: null,
    expectSingle: null,
  };

  function execute() {
    const db = loadDb();
    const rows = getTable(db, tableName);
    const nowIso = new Date().toISOString();

    if (state.action === "insert") {
      const rawItems = Array.isArray(state.payload) ? state.payload : [state.payload];
      if (tableName === "collaborators") {
        for (const item of rawItems) {
          if (
            rows.some(
              (r) => r.document_id === item.document_id && r.user_id === item.user_id
            )
          ) {
            return {
              data: null,
              error: {
                code: "23505",
                message: "duplicate key value violates unique constraint",
              },
            };
          }
        }
      }
      const items = rawItems.map((item) => ({
        id: item.id || generateId(),
        created_at: item.created_at || nowIso,
        updated_at: item.updated_at || nowIso,
        ...item,
      }));
      db[tableName] = [...rows, ...items];
      saveDb(db);
      items.forEach((row) => emitTableChange(tableName, "INSERT", row, null));
      return formatResult(items);
    }

    if (state.action === "upsert") {
      const items = Array.isArray(state.payload) ? state.payload : [state.payload];
      const conflictCols = String(state.upsertConflict || "id")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      const nextRows = [...rows];
      const resultItems = [];

      for (const rawItem of items) {
        const idx = nextRows.findIndex((existing) =>
          conflictCols.every((col) => existing?.[col] === rawItem?.[col])
        );
        if (idx !== -1) {
          const prevRow = nextRows[idx];
          const updated = {
            ...prevRow,
            ...rawItem,
            updated_at: rawItem.updated_at || nowIso,
          };
          nextRows[idx] = updated;
          resultItems.push({ row: updated, event: "UPDATE", prev: prevRow });
        } else {
          const created = {
            id: rawItem.id || generateId(),
            created_at: rawItem.created_at || nowIso,
            updated_at: rawItem.updated_at || nowIso,
            ...rawItem,
          };
          nextRows.push(created);
          resultItems.push({ row: created, event: "INSERT", prev: null });
        }
      }

      db[tableName] = nextRows;
      saveDb(db);
      resultItems.forEach(({ row, event, prev }) => emitTableChange(tableName, event, row, prev));
      return formatResult(resultItems.map((entry) => entry.row));
    }

    if (state.action === "update") {
      const updatedPairs = [];
      const nextRows = rows.map((row) => {
        if (state.filters.every((f) => matchesFilter(row, f))) {
          const updated = { ...row, ...state.payload, updated_at: nowIso };
          updatedPairs.push({ prev: row, next: updated });
          return updated;
        }
        return row;
      });
      db[tableName] = nextRows;
      saveDb(db);
      updatedPairs.forEach(({ next, prev }) => emitTableChange(tableName, "UPDATE", next, prev));
      return formatResult(updatedPairs.map((pair) => pair.next));
    }

    if (state.action === "delete") {
      const deletedRows = [];
      const remaining = rows.filter((row) => {
        const match = state.filters.every((f) => matchesFilter(row, f));
        if (match) deletedRows.push(row);
        return !match;
      });
      db[tableName] = remaining;
      saveDb(db);
      deletedRows.forEach((row) => emitTableChange(tableName, "DELETE", null, row));
      return formatResult(deletedRows);
    }

    const selected = applyModifiers(rows, state);
    return formatResult(selected);
  }

  function formatResult(rows) {
    if (state.expectSingle === "single") {
      if (!rows.length) {
        return {
          data: null,
          error: { code: "PGRST116", message: "The result contains 0 rows" },
        };
      }
      return { data: rows[0], error: null };
    }
    if (state.expectSingle === "maybeSingle") {
      return { data: rows[0] || null, error: null };
    }
    return { data: rows, error: null };
  }

  const builder = {
    select() {
      return builder;
    },
    insert(payload) {
      state.action = "insert";
      state.payload = payload;
      return builder;
    },
    update(payload) {
      state.action = "update";
      state.payload = payload;
      return builder;
    },
    upsert(payload, options = {}) {
      state.action = "upsert";
      state.payload = payload;
      state.upsertConflict = options?.onConflict || "id";
      return builder;
    },
    delete() {
      state.action = "delete";
      return builder;
    },
    eq(column, value) {
      state.filters.push({ type: "eq", column, value });
      return builder;
    },
    neq(column, value) {
      state.filters.push({ type: "neq", column, value });
      return builder;
    },
    in(column, value) {
      state.filters.push({ type: "in", column, value: Array.isArray(value) ? value : [] });
      return builder;
    },
    is(column, value) {
      state.filters.push({ type: "is", column, value });
      return builder;
    },
    not(column, op, value) {
      state.filters.push({ type: "not", column, op, value });
      return builder;
    },
    ilike(column, value) {
      state.filters.push({ type: "ilike", column, value });
      return builder;
    },
    filter(column, op, value) {
      if (op === "in") {
        state.filters.push({ type: "in", column, value: parseInFilterList(value) });
      } else if (op === "eq") {
        state.filters.push({ type: "eq", column, value });
      }
      return builder;
    },
    order(column, { ascending = true } = {}) {
      state.orderBy = { column, ascending };
      return builder;
    },
    limit(count) {
      state.limitCount = count;
      return builder;
    },
    range(from, to) {
      state.rangeFrom = Number(from) || 0;
      state.rangeTo = Number(to);
      return builder;
    },
    single() {
      state.expectSingle = "single";
      return Promise.resolve().then(execute);
    },
    maybeSingle() {
      state.expectSingle = "maybeSingle";
      return Promise.resolve().then(execute);
    },
    then(resolve, reject) {
      return Promise.resolve().then(execute).then(resolve, reject);
    },
    catch(reject) {
      return Promise.resolve().then(execute).catch(reject);
    },
  };

  return builder;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      resolve("");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

const activeChannels = new Set();

function matchesChannelFilter(filterStr, row) {
  if (!filterStr || !row) return true;
  const match = String(filterStr).match(/^([^=]+)=eq\.(.+)$/);
  if (!match) return true;
  const [, col, expected] = match;
  return String(row[col] ?? "") === String(expected);
}

function emitTableChange(tableName, eventType, newRow, oldRow, fromBroadcast = false) {
  const targetRow = newRow || oldRow;
  activeChannels.forEach((ch) => {
    if (!ch._listeners) return;
    ch._listeners.forEach((listener) => {
      if (listener.table && listener.table !== tableName) return;
      if (listener.event && listener.event !== "*" && listener.event !== eventType) return;
      if (!matchesChannelFilter(listener.filter, targetRow)) return;
      try {
        listener.callback({
          eventType,
          table: tableName,
          new: newRow || null,
          old: oldRow || null,
        });
      } catch {
        // ignore listener callback errors
      }
    });
  });

  if (!fromBroadcast && typeof BroadcastChannel !== "undefined") {
    try {
      const bc = new BroadcastChannel("codraft-local-db");
      bc.postMessage({ tableName, eventType, newRow, oldRow });
      bc.close();
    } catch {
      // ignore BroadcastChannel errors
    }
  }
}

if (typeof BroadcastChannel !== "undefined") {
  try {
    const listenerChannel = new BroadcastChannel("codraft-local-db");
    listenerChannel.onmessage = (event) => {
      const { tableName, eventType, newRow, oldRow } = event?.data || {};
      if (tableName) {
        emitTableChange(tableName, eventType, newRow, oldRow, true);
      }
    };
  } catch {
    // ignore BroadcastChannel errors
  }
}

export const localDb = {
  from(tableName) {
    return createQueryBuilder(tableName);
  },

  async rpc(fnName, params = {}) {
    const db = loadDb();
    if (fnName === "get_user_by_email") {
      const rawEmail = params.p_email ?? params.user_email ?? params.email ?? "";
      const target = String(rawEmail).trim().toLowerCase();
      const scalarMode = params.user_email !== undefined && params.p_email === undefined;

      const profiles = getTable(db, "profiles");
      const currentUser = getLocalUser();
      const allUsers = [
        ...profiles,
        {
          id: currentUser.id,
          email: currentUser.email,
          full_name: currentUser.user_metadata?.full_name || "",
          avatar_url: currentUser.user_metadata?.avatar_url || "",
        },
      ];
      let match =
        allUsers.find((p) => String(p.email || "").toLowerCase() === target) ||
        null;

      if (scalarMode) {
        return { data: match ? match.id : null, error: null };
      }

      if (!match) return { data: [], error: null };
      return {
        data: [
          {
            id: match.id,
            email: match.email,
            full_name: match.full_name || "",
            avatar_url: match.avatar_url || "",
          },
        ],
        error: null,
      };
    }

    if (fnName === "get_document_collaborators") {
      const docId = params.p_document_id || params.p_doc_id || params.doc_id || params.document_id;
      const collabs = getTable(db, "collaborators").filter((c) => c.document_id === docId);
      const profiles = getTable(db, "profiles");
      const currentUser = getLocalUser();
      const rows = collabs.map((c) => {
        const profile =
          profiles.find((p) => p.id === c.user_id) ||
          (c.user_id === currentUser.id
            ? {
                email: currentUser.email,
                full_name: currentUser.user_metadata?.full_name || "",
                avatar_url: currentUser.user_metadata?.avatar_url || "",
              }
            : null);
        return {
          ...c,
          email: profile?.email || c.email || "",
          full_name: profile?.full_name || "",
          avatar_url: profile?.avatar_url || "",
        };
      });
      return { data: rows, error: null };
    }

    if (fnName === "accept_document_invitation") {
      const token = params.p_token || params.token;
      const userId = params.p_user_id || params.user_id || getLocalUser().id;

      const docInvites = getTable(db, "document_invitations");
      const legacyInvites = getTable(db, "invitations");
      const exactLocal =
        docInvites.find((i) => i.token === token) ||
        legacyInvites.find((i) => i.token === token);

      if (exactLocal?.revoked_at) {
        return {
          data: { ok: false, error: "This invitation link has been revoked." },
          error: null,
        };
      }

      const decoded = !exactLocal ? decodeInviteToken(token) : null;
      const invite = exactLocal || (decoded
        ? {
            document_id: decoded.documentId,
            role: decoded.role,
            expires_at: decoded.expiresAt ? new Date(decoded.expiresAt).toISOString() : null,
            token_id: decoded.id,
          }
        : null);

      if (!invite) {
        return {
          data: { ok: false, error: "Invitation link is invalid, expired, or revoked." },
          error: null,
        };
      }
      if (invite.expires_at && Date.parse(invite.expires_at) <= Date.now()) {
        return {
          data: { ok: false, error: "Invitation link has expired." },
          error: null,
        };
      }

      const collabs = getTable(db, "collaborators");
      const existingIdx = collabs.findIndex(
        (c) => c.document_id === invite.document_id && c.user_id === userId
      );
      if (existingIdx === -1) {
        const newCollab = {
          id: generateId(),
          document_id: invite.document_id,
          user_id: userId,
          role: invite.role || "editor",
          created_at: new Date().toISOString(),
        };
        db.collaborators = [...collabs, newCollab];
        saveDb(db);
        emitTableChange("collaborators", "INSERT", newCollab, null);
      } else {
        const prevCollab = collabs[existingIdx];
        const nextCollab = {
          ...prevCollab,
          role: invite.role || prevCollab.role || "editor",
        };
        db.collaborators = collabs.map((c, idx) => (idx === existingIdx ? nextCollab : c));
        saveDb(db);
        emitTableChange("collaborators", "UPDATE", nextCollab, prevCollab);
      }

      try {
        if (typeof sessionStorage !== "undefined") {
          sessionStorage.setItem(
            `codraft-invite-grant-${invite.document_id}`,
            JSON.stringify({
              role: invite.role || "editor",
              tokenId: invite.token_id || decoded?.id || token,
            })
          );
        }
      } catch {
        // ignore storage errors
      }

      return {
        data: { ok: true, document_id: invite.document_id, role: invite.role || "editor" },
        error: null,
      };
    }

    return { data: null, error: null };
  },

  storage: {
    from(bucket) {
      return {
        async upload(filePath, file) {
          const store = readStore(STORAGE_BUCKETS_KEY, {});
          const key = `${bucket}:${filePath}`;
          if (file && typeof Blob !== "undefined" && file instanceof Blob) {
            store[key] = await readFileAsDataUrl(file);
            writeStore(STORAGE_BUCKETS_KEY, store);
          }
          return { data: { path: filePath }, error: null };
        },
        getPublicUrl(filePath) {
          const store = readStore(STORAGE_BUCKETS_KEY, {});
          return { data: { publicUrl: store[`${bucket}:${filePath}`] || "" } };
        },
      };
    },
  },

  channel(name) {
    let broadcastChannel = null;
    const ch = {
      name,
      _isLocalChannel: true,
      _listeners: [],
      _broadcastListeners: [],
      on(type, config, callback) {
        if (type === "postgres_changes" && typeof callback === "function") {
          ch._listeners.push({
            event: config?.event || "*",
            table: config?.table || null,
            filter: config?.filter || null,
            callback,
          });
        } else if (type === "broadcast" && typeof callback === "function") {
          ch._broadcastListeners.push({
            event: config?.event || "*",
            callback,
          });
        }
        return ch;
      },
      send({ type, event, payload }) {
        if (type === "broadcast" && broadcastChannel) {
          try {
            broadcastChannel.postMessage({ event, payload });
          } catch {
            // ignore BroadcastChannel errors
          }
        }
      },
      subscribe(statusCallback) {
        activeChannels.add(ch);
        if (ch._broadcastListeners.length > 0 && typeof BroadcastChannel !== "undefined") {
          try {
            broadcastChannel = new BroadcastChannel(`codraft-bc-${name}`);
            broadcastChannel.onmessage = (evt) => {
              const msg = evt?.data || {};
              ch._broadcastListeners.forEach((listener) => {
                if (listener.event === "*" || listener.event === msg.event) {
                  try {
                    listener.callback({ payload: msg.payload });
                  } catch {
                    // ignore listener errors
                  }
                }
              });
            };
          } catch {
            // ignore BroadcastChannel errors
          }
        }
        if (typeof statusCallback === "function") {
          statusCallback("SUBSCRIBED");
        }
        return ch;
      },
      unsubscribe() {
        activeChannels.delete(ch);
        if (broadcastChannel) {
          broadcastChannel.close();
          broadcastChannel = null;
        }
        return Promise.resolve("ok");
      },
    };
    return ch;
  },

  removeChannel(ch) {
    if (ch) {
      activeChannels.delete(ch);
      ch.unsubscribe?.();
    }
    return Promise.resolve("ok");
  },
};
