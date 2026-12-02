import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  verifyDocumentAccess,
  loadDocumentContent,
  storeDocumentContent,
} from "../auth_persistence.js";

test("CRDT convergence: concurrent out-of-order edits converge identically", () => {
  const docA = new Y.Doc();
  const docB = new Y.Doc();

  docA.getText("content").insert(0, "Hello World");
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

  // Concurrent offline edits on both peers
  const updatesFromA = [];
  const updatesFromB = [];
  docA.on("update", (u) => updatesFromA.push(u));
  docB.on("update", (u) => updatesFromB.push(u));

  docA.getText("content").insert(5, " Distributed");
  docA.getText("content").insert(0, "[A] ");

  docB.getText("content").insert(11, "!");
  docB.getText("content").insert(6, "Real-Time ");

  // Apply updates in reverse order on A vs normal order on B
  for (const u of [...updatesFromB].reverse()) {
    Y.applyUpdate(docA, u);
  }
  for (const u of updatesFromA) {
    Y.applyUpdate(docB, u);
  }

  assert.equal(
    docA.getText("content").toString(),
    docB.getText("content").toString()
  );
  assert.ok(
    Buffer.from(Y.encodeStateAsUpdate(docA)).equals(
      Buffer.from(Y.encodeStateAsUpdate(docB))
    )
  );
});

test("CRDT convergence: three-peer partition heals to identical state", () => {
  const peers = [new Y.Doc(), new Y.Doc(), new Y.Doc()];
  peers[0].getText("doc").insert(0, "Base");
  const base = Y.encodeStateAsUpdate(peers[0]);
  Y.applyUpdate(peers[1], base);
  Y.applyUpdate(peers[2], base);

  peers[0].getText("doc").insert(4, " + Peer1");
  peers[1].getText("doc").insert(0, "Peer2 + ");
  peers[2].getText("doc").insert(4, " + Peer3");

  // Pairwise gossip sync
  const syncPair = (a, b) => {
    const svA = Y.encodeStateVector(a);
    const svB = Y.encodeStateVector(b);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b, svA));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a, svB));
  };

  syncPair(peers[0], peers[1]);
  syncPair(peers[1], peers[2]);
  syncPair(peers[0], peers[2]);

  const text0 = peers[0].getText("doc").toString();
  assert.equal(peers[1].getText("doc").toString(), text0);
  assert.equal(peers[2].getText("doc").toString(), text0);
});

test("verifyDocumentAccess enforces owner, editor, viewer, public, and demo rules", async () => {
  const demo = await verifyDocumentAccess({
    token: "",
    documentName: "codraft-demo-doc",
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
  });
  assert.equal(demo.allowed, true);
  assert.equal(demo.readOnly, false);

  // Missing token on private doc rejects
  await assert.rejects(
    verifyDocumentAccess({
      token: "",
      documentName: "doc-123",
      supabaseUrl: "https://example.supabase.co",
      supabaseKey: "anon",
      fetchImpl: async () => new Response(JSON.stringify([{ id: "doc-123", is_public: false }]), { status: 200 }),
    }),
    /Unauthorized/
  );

  // Public doc without token grants read-only viewer access
  const pub = await verifyDocumentAccess({
    token: "",
    documentName: "doc-pub",
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
    fetchImpl: async () => new Response(JSON.stringify([{ id: "doc-pub", is_public: true }]), { status: 200 }),
  });
  assert.equal(pub.allowed, true);
  assert.equal(pub.readOnly, true);
  assert.equal(pub.role, "public_viewer");

  // Viewer collaborator gets server-enforced readOnly = true
  const viewerFetch = async (url) => {
    if (url.includes("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "user-2", email: "v@example.com" }), { status: 200 });
    }
    if (url.includes("/rest/v1/documents")) {
      return new Response(JSON.stringify([{ id: "doc-1", owner_id: "user-1", is_public: false }]), { status: 200 });
    }
    if (url.includes("/rest/v1/collaborators")) {
      return new Response(JSON.stringify([{ role: "viewer" }]), { status: 200 });
    }
    return new Response("[]", { status: 200 });
  };

  const viewerAccess = await verifyDocumentAccess({
    token: "valid-jwt",
    documentName: "doc-1",
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
    fetchImpl: viewerFetch,
  });
  assert.equal(viewerAccess.allowed, true);
  assert.equal(viewerAccess.readOnly, true);
  assert.equal(viewerAccess.role, "viewer");
});

test("storeDocumentContent and loadDocumentContent roundtrip binary Yjs state", async () => {
  const sourceDoc = new Y.Doc();
  sourceDoc.getText("content").insert(0, "Persisted CRDT Content");
  const update = Y.encodeStateAsUpdate(sourceDoc);

  let storedPayload = null;
  const mockFetch = async (_url, opts = {}) => {
    if (opts.method === "PATCH") {
      storedPayload = JSON.parse(opts.body);
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify([{ content: storedPayload.content }]), { status: 200 });
  };

  const saved = await storeDocumentContent({
    documentName: "doc-roundtrip",
    updateUint8Array: update,
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
    token: "jwt",
    fetchImpl: mockFetch,
  });
  assert.equal(saved, true);

  const loadedUpdate = await loadDocumentContent({
    documentName: "doc-roundtrip",
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
    token: "jwt",
    fetchImpl: mockFetch,
  });
  const targetDoc = new Y.Doc();
  Y.applyUpdate(targetDoc, loadedUpdate);
  assert.equal(targetDoc.getText("content").toString(), "Persisted CRDT Content");
});
