import {
  DEFAULT_LOCAL_USER,
  generateCollaboratorIdentity,
  getLocalUser,
  getTabCollaboratorIdentity,
  subscribeLocalUser,
  updateLocalUser,
} from "../components/local_user";
import { decodeInviteToken, deterministicUuidFromKey, encodeInviteToken } from "../utils/inviteToken";
import { localDb } from "../components/local_db";
import { createHybridClient } from "../components/hybrid_db";
import { shouldUseHocuspocusWs } from "../utils/network";

if (!global.crypto) {
  global.crypto = require("node:crypto").webcrypto;
}
const Y = require("yjs");
const { SupabaseYjsProvider } = require("../components/supabase_yjs_provider");

describe("Local User & Local DB end-to-end (no login system)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("getLocalUser generates a persistent UUID and updateLocalUser persists & notifies subscribers", () => {
    const initial = getLocalUser();
    expect(initial.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(initial.email).toBe(DEFAULT_LOCAL_USER.email);
    expect(getLocalUser().id).toBe(initial.id);

    const events = [];
    const unsubscribe = subscribeLocalUser((u) => events.push(u));

    const updated = updateLocalUser({
      email: "  Alex@CoDraft.dev ",
      data: { full_name: "Alex Writer" },
    });

    expect(updated.email).toBe("alex@codraft.dev");
    expect(updated.user_metadata.full_name).toBe("Alex Writer");
    expect(getLocalUser().email).toBe("alex@codraft.dev");
    expect(events).toHaveLength(1);

    unsubscribe();
  });

  test("collaborator identity assigns unique names on link join and avoids collisions", () => {
    sessionStorage.clear();
    const first = getTabCollaboratorIdentity({
      user: DEFAULT_LOCAL_USER,
      docId: "doc-collab-1",
      isCollabLink: true,
    });
    expect(first.name).toBeTruthy();
    expect(first.name).not.toBe(DEFAULT_LOCAL_USER.user_metadata.full_name);
    expect(first.color).toMatch(/^#[0-9a-f]{6}$/i);

    // Same tab keeps stable identity
    const sameTab = getTabCollaboratorIdentity({
      user: DEFAULT_LOCAL_USER,
      docId: "doc-collab-1",
      isCollabLink: true,
    });
    expect(sameTab.name).toBe(first.name);

    // Collision avoidance produces a distinct collaborator name
    const second = generateCollaboratorIdentity([first.name]);
    expect(second.name).not.toBe(first.name);
  });

  test("self-contained invite tokens work across fresh browsers/devices without local DB rows", async () => {
    sessionStorage.clear();
    const token = encodeInviteToken({
      id: "tok12345",
      documentId: "remote-doc-42",
      role: "viewer",
    });
    const decoded = decodeInviteToken(token);
    expect(decoded.documentId).toBe("remote-doc-42");
    expect(decoded.role).toBe("viewer");

    const accepted = await localDb.rpc("accept_document_invitation", { p_token: token });
    expect(accepted.error).toBeNull();
    expect(accepted.data.ok).toBe(true);
    expect(accepted.data.document_id).toBe("remote-doc-42");
    expect(accepted.data.role).toBe("viewer");

    const expiredToken = encodeInviteToken({
      documentId: "remote-doc-42",
      role: "editor",
      expiresAt: Date.now() - 10_000,
    });
    const expiredRes = await localDb.rpc("accept_document_invitation", { p_token: expiredToken });
    expect(expiredRes.data.ok).toBe(false);
  });

  test("createHybridClient syncs to remote DB when available and falls back cleanly to localDb on error", async () => {
    const remoteRows = new Map();
    const mockRemote = {
      from: (table) => {
        const filters = [];
        let mode = "select";
        let payload = null;
        const exec = async () => {
          if (table === "documents" && mode === "upsert") {
            const list = Array.isArray(payload) ? payload : [payload];
            list.forEach((r) => remoteRows.set(r.id, r));
            return { data: list, error: null };
          }
          if (table === "documents" && mode === "select") {
            let rows = Array.from(remoteRows.values());
            filters.forEach(([col, val]) => {
              rows = rows.filter((r) => r[col] === val);
            });
            return { data: rows, error: null };
          }
          return { data: [], error: null };
        };
        const b = {
          select: () => b,
          upsert: (data) => {
            mode = "upsert";
            payload = data;
            return b;
          },
          eq: (c, v) => {
            filters.push([c, v]);
            return b;
          },
          maybeSingle: async () => {
            const r = await exec();
            return { data: r.data[0] || null, error: null };
          },
          then: (res, rej) => exec().then(res, rej),
        };
        return b;
      },
    };

    const hybrid = createHybridClient(mockRemote);
    const created = await hybrid
      .from("documents")
      .insert([{ title: "Cloud Synced Doc", owner_id: deterministicUuidFromKey("owner") }])
      .select()
      .single();

    expect(created.error).toBeNull();
    expect(remoteRows.has(created.data.id)).toBe(true);

    // Clear localStorage to simulate a second browser loading via link
    localStorage.clear();
    const fetchedFromCloud = await hybrid
      .from("documents")
      .select("*")
      .eq("id", created.data.id)
      .maybeSingle();

    expect(fetchedFromCloud.data?.title).toBe("Cloud Synced Doc");

    // Failing remote falls back seamlessly to localDb
    const failingHybrid = createHybridClient({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: { message: "RLS denied" } }),
          }),
        }),
      }),
    });
    const fallbackRes = await failingHybrid
      .from("documents")
      .select("*")
      .eq("id", created.data.id)
      .maybeSingle();
    expect(fallbackRes.data?.title).toBe("Cloud Synced Doc");
  });

  test("localDb supports documents CRUD, single PGRST116, and rpc", async () => {
    const inserted = await localDb
      .from("documents")
      .insert([{ title: "My Doc", owner_id: "u-1" }])
      .select()
      .single();

    expect(inserted.error).toBeNull();
    expect(inserted.data.title).toBe("My Doc");

    const listed = await localDb
      .from("documents")
      .select("*")
      .eq("owner_id", "u-1")
      .order("created_at", { ascending: false });

    expect(listed.error).toBeNull();
    expect(listed.data).toHaveLength(1);

    const missingCollab = await localDb
      .from("collaborators")
      .select("role")
      .eq("document_id", inserted.data.id)
      .eq("user_id", "u-1")
      .single();

    expect(missingCollab.data).toBeNull();
    expect(missingCollab.error.code).toBe("PGRST116");
  });

  test("localDb RPCs (get_user_by_email, accept_document_invitation), range(), and realtime channels work", async () => {
    await localDb.from("profiles").insert([
      { id: "u-owner", email: "owner@example.com", full_name: "Owner" },
      { id: "u-teammate", email: "teammate@example.com", full_name: "Teammate" },
    ]);

    // p_email returns array for InviteCollaborator
    const arrRes = await localDb.rpc("get_user_by_email", { p_email: "OWNER@example.com" });
    expect(arrRes.data).toHaveLength(1);
    expect(arrRes.data[0].id).toBe("u-owner");

    // user_email returns scalar id for WorkspaceDetailPage
    const scalarRes = await localDb.rpc("get_user_by_email", { user_email: "teammate@example.com" });
    expect(scalarRes.data).toBe("u-teammate");

    // Realtime channel receives INSERT events
    const received = [];
    const ch = localDb
      .channel("doc-comments-doc-1")
      .on(
        "postgres_changes",
        { event: "INSERT", table: "document_comments", filter: "document_id=eq.doc-1" },
        (payload) => received.push(payload.new)
      )
      .subscribe();

    await localDb.from("document_comments").insert([
      { document_id: "doc-1", body: "Hello realtime", author_id: "u-owner" },
    ]);
    expect(received).toHaveLength(1);
    expect(received[0].body).toBe("Hello realtime");
    await localDb.removeChannel(ch);

    // document_invitations + accept_document_invitation works for default local user without login
    await localDb.from("document_invitations").insert([
      { document_id: "doc-1", token: "tok-123", role: "editor", created_by: "u-owner" },
    ]);
    const accepted = await localDb.rpc("accept_document_invitation", { p_token: "tok-123" });
    expect(accepted.error).toBeNull();
    expect(accepted.data.ok).toBe(true);
    expect(accepted.data.document_id).toBe("doc-1");

    // Duplicate collaborator insert returns 23505
    const dupCollab = await localDb.from("collaborators").insert([
      { document_id: "doc-1", user_id: getLocalUser().id, role: "viewer" },
    ]);
    expect(dupCollab.error.code).toBe("23505");

    // range(from, to) works for snapshot pruning
    await localDb.from("document_versions").insert([
      { doc_id: "doc-1", snapshot: "a", is_auto_save: true },
      { doc_id: "doc-1", snapshot: "b", is_auto_save: true },
      { doc_id: "doc-1", snapshot: "c", is_auto_save: true },
    ]);
    const ranged = await localDb
      .from("document_versions")
      .select("id")
      .eq("doc_id", "doc-1")
      .range(1, 2);
    expect(ranged.data).toHaveLength(2);
  });

  test("SupabaseYjsProvider syncs two peers over Supabase Realtime broadcast and persists updates", async () => {
    expect(shouldUseHocuspocusWs("ws://localhost:1234")).toBe(false);
    expect(shouldUseHocuspocusWs("wss://collab.example.com")).toBe(true);

    // Build an in-memory Supabase Realtime bus shared between two simulated clients
    const rooms = new Map();
    const persisted = [];
    const createMockSupabase = () => ({
      channel(name) {
        if (!rooms.has(name)) rooms.set(name, new Set());
        const peers = rooms.get(name);
        const handlers = [];
        const ch = {
          on(type, { event }, cb) {
            handlers.push({ type, event, cb });
            return ch;
          },
          subscribe(statusCb) {
            peers.add(ch);
            if (statusCb) statusCb("SUBSCRIBED");
            return ch;
          },
          send({ type, event, payload }) {
            peers.forEach((other) => {
              if (other === ch) return;
              other._dispatch(type, event, payload);
            });
          },
          _dispatch(type, event, payload) {
            handlers.forEach((h) => {
              if (h.type === type && h.event === event) {
                h.cb({ payload });
              }
            });
          },
        };
        return ch;
      },
      removeChannel(ch) {
        rooms.forEach((peers) => peers.delete(ch));
        return Promise.resolve("ok");
      },
      from() {
        return {
          update(payload) {
            return {
              eq(_col, id) {
                persisted.push({ id, ...payload });
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      },
    });

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    let statusA = "";
    let syncedA = false;

    const providerA = new SupabaseYjsProvider({
      supabase: createMockSupabase(),
      name: "doc-realtime-test",
      document: docA,
      canPersist: () => true,
      onStatus: ({ status }) => {
        statusA = status;
      },
      onSynced: ({ state }) => {
        syncedA = state;
      },
    });
    const providerB = new SupabaseYjsProvider({
      supabase: createMockSupabase(),
      name: "doc-realtime-test",
      document: docB,
      canPersist: () => false,
    });

    expect(statusA).toBe("connected");
    expect(syncedA).toBe(true);

    docA.getText("content").insert(0, "Hello from Vercel!");
    expect(docB.getText("content").toString()).toBe("Hello from Vercel!");

    docB.getText("content").insert(18, " Synced.");
    expect(docA.getText("content").toString()).toBe("Hello from Vercel! Synced.");

    await providerA.flushPersist();
    expect(persisted.length).toBe(1);
    expect(persisted[0].id).toBe("doc-realtime-test");
    expect(typeof persisted[0].content).toBe("string");

    providerA.destroy();
    providerB.destroy();
    docA.destroy();
    docB.destroy();
  });
});
