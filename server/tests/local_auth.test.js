import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { PassThrough } from "node:stream";
import { createHttpApp } from "../app.js";
import { createLocalAuthStore } from "../local_auth.js";
import {
  loadDocumentContent,
  storeDocumentContent,
  verifyDocumentAccess,
  verifyUserToken,
} from "../auth_persistence.js";
import * as Y from "yjs";

async function invokeApp(app, { method = "GET", path: reqPath = "/", headers = {}, body = null } = {}) {
  const socket = new PassThrough();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = reqPath;
  req.headers = {};
  for (const [k, v] of Object.entries(headers)) {
    req.headers[k.toLowerCase()] = v;
  }

  const res = new http.ServerResponse(req);
  const chunks = [];
  res.write = (chunk) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return true;
  };

  const done = new Promise((resolve) => {
    const origEnd = res.end.bind(res);
    res.end = (chunk, ...args) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const result = origEnd(chunk, ...args);
      resolve();
      return result;
    };
  });

  let buf = null;
  if (body !== null && body !== undefined) {
    buf = typeof body === "string" ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
    req.headers["content-length"] = String(buf.length);
    req.headers["content-type"] = req.headers["content-type"] || "application/json";
  }

  app(req, res);
  if (buf) req.push(buf);
  req.push(null);
  await done;

  const text = Buffer.concat(chunks).toString("utf8");
  return {
    status: res.statusCode,
    body: text ? JSON.parse(text) : null,
  };
}

test("Local auth signup, duplicate check, login, session, and token verification", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codraft-auth-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const store = createLocalAuthStore({ dataDir: tmpDir, tokenSecret: "test-secret" });
  const app = createHttpApp({ localAuthStore: store });

  const signupRes = await invokeApp(app, {
    method: "POST",
    path: "/api/auth/signup",
    body: {
      fullName: "Ashwani Tester",
      email: "  Ashwani@Example.com ",
      password: "password123",
    },
  });
  assert.equal(signupRes.status, 201);
  assert.equal(signupRes.body.user.email, "ashwani@example.com");
  assert.equal(signupRes.body.user.user_metadata.full_name, "Ashwani Tester");
  assert.ok(signupRes.body.session.access_token.startsWith("local."));

  const dupRes = await invokeApp(app, {
    method: "POST",
    path: "/api/auth/signup",
    body: {
      fullName: "Ashwani Duplicate",
      email: "ashwani@example.com",
      password: "password123",
    },
  });
  assert.equal(dupRes.status, 409);

  const badLogin = await invokeApp(app, {
    method: "POST",
    path: "/api/auth/login",
    body: {
      email: "ashwani@example.com",
      password: "wrongpassword",
    },
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await invokeApp(app, {
    method: "POST",
    path: "/api/auth/login",
    body: {
      email: "ASHWANI@example.com",
      password: "password123",
    },
  });
  assert.equal(goodLogin.status, 200);
  const token = goodLogin.body.session.access_token;
  assert.ok(token.startsWith("local."));

  const sessionRes = await invokeApp(app, {
    method: "GET",
    path: "/api/auth/session",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(sessionRes.status, 200);
  assert.equal(sessionRes.body.user.email, "ashwani@example.com");

  const verifiedUser = await verifyUserToken({
    token,
    localAuthStore: store,
  });
  assert.equal(verifiedUser.skipped, false);
  assert.equal(verifiedUser.user.email, "ashwani@example.com");

  const access = await verifyDocumentAccess({
    token,
    documentName: "doc-123",
    localAuthStore: store,
  });
  assert.equal(access.allowed, true);
  assert.equal(access.readOnly, false);

  // User lookup requires auth and resolves registered user by email
  const unauthLookup = await invokeApp(app, {
    method: "GET",
    path: "/api/users/lookup?email=ashwani@example.com",
  });
  assert.equal(unauthLookup.status, 401);

  const lookupRes = await invokeApp(app, {
    method: "GET",
    path: "/api/users/lookup?email=ASHWANI@example.com",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(lookupRes.status, 200);
  assert.equal(lookupRes.body.user.email, "ashwani@example.com");

  // Local-auth token persists and loads Yjs document state locally
  const ydoc = new Y.Doc();
  ydoc.getText("content").insert(0, "Synced local-auth content");
  const update = Y.encodeStateAsUpdate(ydoc);
  const docsDir = path.join(tmpDir, "docs");
  const saved = await storeDocumentContent({
    documentName: "doc-123",
    updateUint8Array: update,
    token,
    localDocsDir: docsDir,
  });
  assert.equal(saved, true);

  const loaded = await loadDocumentContent({
    documentName: "doc-123",
    token,
    localDocsDir: docsDir,
  });
  assert.ok(loaded instanceof Uint8Array);
  const loadedDoc = new Y.Doc();
  Y.applyUpdate(loadedDoc, loaded);
  assert.equal(loadedDoc.getText("content").toString(), "Synced local-auth content");
});
