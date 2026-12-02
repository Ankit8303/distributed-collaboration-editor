import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { PassThrough } from "node:stream";
import { createHttpApp } from "../app.js";
import { createRateLimiter } from "../rate_limiter.js";
import { validateInvitePayload } from "../validation.js";
import { createLogger } from "../logger.js";

async function invokeApp(app, { method = "GET", path = "/", headers = {}, body = null } = {}) {
  const socket = new PassThrough();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = path;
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
  }

  app(req, res);

  if (buf) {
    req.push(buf);
  }
  req.push(null);

  await done;

  const rawBody = Buffer.concat(chunks).toString("utf8");
  const respHeaders = {};
  for (const [k, v] of Object.entries(res.getHeaders())) {
    respHeaders[k.toLowerCase()] = String(v);
  }

  return {
    status: res.statusCode,
    headers: respHeaders,
    text: rawBody,
    json: () => JSON.parse(rawBody),
  };
}

test("Security headers and correlation ID are attached to responses", async () => {
  const app = createHttpApp({ supabaseUrl: "", supabaseKey: "" });
  const res = await invokeApp(app, {
    path: "/health",
    headers: { "X-Request-Id": "req-trace-123" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.equal(res.headers["x-frame-options"], "DENY");
  assert.equal(res.headers["x-request-id"], "req-trace-123");
  assert.ok(res.headers["content-security-policy"]?.includes("default-src 'none'"));
  assert.equal(res.json().ok, true);
});

test("POST /api/send-invite enforces auth, schema validation, and phishing URL allowlist", async () => {
  let deliveredMail = null;
  const app = createHttpApp({
    allowedOrigins: ["http://localhost:3000"],
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "anon",
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: "user-1", email: "owner@example.com" }), { status: 200 }),
    sendMailImpl: async (msg) => {
      deliveredMail = msg;
    },
  });

  // 1. Missing bearer token -> 401
  const unauth = await invokeApp(app, {
    method: "POST",
    path: "/api/send-invite",
    headers: { "Content-Type": "application/json" },
    body: {},
  });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.json().error.code, "UNAUTHORIZED");

  // 2. Invalid email + phishing origin -> 422
  const invalid = await invokeApp(app, {
    method: "POST",
    path: "/api/send-invite",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer valid-jwt",
    },
    body: {
      toEmail: "not-an-email",
      role: "admin",
      collabUrl: "https://evil.example.com/collab/123",
    },
  });
  assert.equal(invalid.status, 422);
  const invalidBody = invalid.json();
  assert.equal(invalidBody.error.code, "VALIDATION_ERROR");
  assert.ok(invalidBody.error.details.toEmail);
  assert.ok(invalidBody.error.details.role);
  assert.ok(invalidBody.error.details.collabUrl);

  // 3. Valid request escapes HTML and delivers
  const ok = await invokeApp(app, {
    method: "POST",
    path: "/api/send-invite",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer valid-jwt",
    },
    body: {
      toEmail: "teammate@example.com",
      inviterEmail: "owner@example.com",
      documentTitle: "<script>alert(1)</script> Roadmap",
      role: "editor",
      collabUrl: "http://localhost:3000/collab/doc-1",
    },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json().sent, true);
  assert.ok(!deliveredMail.html.includes("<script>"));
  assert.ok(deliveredMail.html.includes("&lt;script&gt;"));
});

test("POST /api/send-invite returns 400 on malformed JSON and /metrics is not exposed", async () => {
  const app = createHttpApp({
    supabaseUrl: "",
    supabaseKey: "",
  });

  const badJson = await invokeApp(app, {
    method: "POST",
    path: "/api/send-invite",
    headers: { "Content-Type": "application/json" },
    body: "{bad json",
  });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json().error.code, "INVALID_JSON");

  const metricsRes = await invokeApp(app, { path: "/metrics" });
  assert.equal(metricsRes.status, 404);
});

test("Rate limiter blocks requests past limit with 429 and Retry-After", async () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, keyGenerator: () => "client-1" });
  const callLimiter = () =>
    new Promise((resolve) => {
      const headers = {};
      let statusCode = 200;
      const res = {
        setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
        status: (code) => { statusCode = code; return res; },
        json: (body) => resolve({ statusCode, headers, body }),
      };
      limiter({}, res, () => resolve({ statusCode, headers, nextCalled: true }));
    });

  assert.equal((await callLimiter()).nextCalled, true);
  assert.equal((await callLimiter()).nextCalled, true);
  const third = await callLimiter();
  assert.equal(third.statusCode, 429);
  assert.equal(third.body.error.code, "RATE_LIMIT_EXCEEDED");
  assert.ok(Number(third.headers["retry-after"]) >= 1);
});

test("validateInvitePayload rejects non-document paths", () => {
  const res = validateInvitePayload(
    {
      toEmail: "a@example.com",
      role: "viewer",
      collabUrl: "http://localhost:3000/login",
    },
    ["http://localhost:3000"]
  );
  assert.equal(res.ok, false);
  assert.ok(res.errors.collabUrl);
});

test("Structured logger redacts secrets and masks PII emails", () => {
  const lines = [];
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => {
    lines.push(String(chunk));
    return true;
  };
  try {
    const log = createLogger({ service: "codraft-test" });
    log.info("audit_check", { token: "super-secret-jwt", toEmail: "alice@example.com" });
  } finally {
    process.stdout.write = origWrite;
  }
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.token, "[REDACTED]");
  assert.equal(parsed.toEmail, "a***@example.com");
});
