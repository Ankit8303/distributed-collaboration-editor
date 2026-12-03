import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

test("verifyDocumentAccess allows open access for demo and collaborative documents without login", async () => {
  const demo = await verifyDocumentAccess({
    documentName: "codraft-demo-doc",
  });
  assert.equal(demo.allowed, true);
  assert.equal(demo.readOnly, false);
  assert.equal(demo.role, "demo");

  const docAccess = await verifyDocumentAccess({
    documentName: "doc-123",
  });
  assert.equal(docAccess.allowed, true);
  assert.equal(docAccess.readOnly, false);
  assert.equal(docAccess.role, "editor");
});

test("storeDocumentContent and loadDocumentContent roundtrip binary Yjs state via local disk and remote REST", async (t) => {
  const sourceDoc = new Y.Doc();
  sourceDoc.getText("content").insert(0, "Persisted CRDT Content");
  const update = Y.encodeStateAsUpdate(sourceDoc);

  // 1. Local disk persistence without Supabase or auth tokens
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codraft-docs-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const localSaved = await storeDocumentContent({
    documentName: "doc-local",
    updateUint8Array: update,
    localDocsDir: tmpDir,
  });
  assert.equal(localSaved, true);

  const localLoaded = await loadDocumentContent({
    documentName: "doc-local",
    localDocsDir: tmpDir,
  });
  const localTarget = new Y.Doc();
  Y.applyUpdate(localTarget, localLoaded);
  assert.equal(localTarget.getText("content").toString(), "Persisted CRDT Content");

  // 2. Remote REST persistence without user token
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
    fetchImpl: mockFetch,
  });
  assert.equal(saved, true);

  const loadedUpdate = await loadDocumentContent({
    documentName: "doc-roundtrip",
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
    fetchImpl: mockFetch,
  });
  const targetDoc = new Y.Doc();
  Y.applyUpdate(targetDoc, loadedUpdate);
  assert.equal(targetDoc.getText("content").toString(), "Persisted CRDT Content");
});
