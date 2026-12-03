import { simpleAuth } from "../components/simple_auth";
import { localDb } from "../components/local_db";
import { shouldUseHocuspocusWs } from "../utils/network";

if (!global.crypto) {
  global.crypto = require("node:crypto").webcrypto;
}
const Y = require("yjs");
const { SupabaseYjsProvider } = require("../components/supabase_yjs_provider");

describe("Simple Auth & Local DB end-to-end (no Supabase signup)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("signUp -> signOut -> signInWithPassword works immediately", async () => {
    const signup = await simpleAuth.signUp({
      email: "AshwaniC270@gmail.com",
      password: "mypassword1",
      options: { data: { full_name: "Ashwani" } },
    });

    expect(signup.error).toBeNull();
    expect(signup.data.user.email).toBe("ashwanic270@gmail.com");
    expect(signup.data.session.access_token).toBeTruthy();

    const dup = await simpleAuth.signUp({
      email: "ashwanic270@gmail.com",
      password: "mypassword1",
      options: { data: { full_name: "Ashwani" } },
    });
    expect(dup.error).toBeTruthy();

    await simpleAuth.signOut();
    const afterLogout = await simpleAuth.getSession();
    expect(afterLogout.data.session).toBeNull();

    const badLogin = await simpleAuth.signInWithPassword({
      email: "ashwanic270@gmail.com",
      password: "wrongpassword",
    });
    expect(badLogin.error).toBeTruthy();

    const goodLogin = await simpleAuth.signInWithPassword({
      email: "  ashwanic270@gmail.com ",
      password: "mypassword1",
    });
    expect(goodLogin.error).toBeNull();
    expect(goodLogin.data.user.id).toBe(signup.data.user.id);
    expect(goodLogin.data.session.access_token).toBeTruthy();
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
    const owner = await simpleAuth.signUp({
      email: "owner@example.com",
      password: "password123",
      options: { data: { full_name: "Owner" } },
    });
    const invitee = await simpleAuth.signUp({
      email: "teammate@example.com",
      password: "password123",
      options: { data: { full_name: "Teammate" } },
    });

    // p_email returns array for InviteCollaborator
    const arrRes = await localDb.rpc("get_user_by_email", { p_email: "OWNER@example.com" });
    expect(arrRes.data).toHaveLength(1);
    expect(arrRes.data[0].id).toBe(owner.data.user.id);

    // user_email returns scalar id for WorkspaceDetailPage
    const scalarRes = await localDb.rpc("get_user_by_email", { user_email: "teammate@example.com" });
    expect(scalarRes.data).toBe(invitee.data.user.id);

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
      { document_id: "doc-1", body: "Hello realtime", author_id: owner.data.user.id },
    ]);
    expect(received).toHaveLength(1);
    expect(received[0].body).toBe("Hello realtime");
    await localDb.removeChannel(ch);

    // document_invitations + accept_document_invitation
    await localDb.from("document_invitations").insert([
      { document_id: "doc-1", token: "tok-123", role: "editor", created_by: owner.data.user.id },
    ]);
    const accepted = await localDb.rpc("accept_document_invitation", { p_token: "tok-123" });
    expect(accepted.error).toBeNull();
    expect(accepted.data.ok).toBe(true);
    expect(accepted.data.document_id).toBe("doc-1");

    // Duplicate collaborator insert returns 23505
    const dupCollab = await localDb.from("collaborators").insert([
      { document_id: "doc-1", user_id: invitee.data.user.id, role: "viewer" },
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
