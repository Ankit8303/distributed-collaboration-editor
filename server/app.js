import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import nodemailer from "nodemailer";
import { logger } from "./logger.js";
import { createRateLimiter } from "./rate_limiter.js";
import { validateInvitePayload } from "./validation.js";
import { verifyUserToken } from "./auth_persistence.js";
import { defaultLocalAuthStore } from "./local_auth.js";

const KNOWN_ROUTES = new Set([
  "/",
  "/health",
  "/api/send-invite",
  "/api/auth/signup",
  "/api/auth/login",
  "/api/auth/session",
  "/api/auth/update-user",
  "/api/users/lookup",
]);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sendError(res, status, code, message, details) {
  const payload = { error: { code, message } };
  if (details !== undefined) payload.error.details = details;
  return res.status(status).json(payload);
}

export function createHttpApp({
  allowedOrigins = ["http://localhost:3000"],
  supabaseUrl = process.env.SUPABASE_URL,
  supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY,
  smtpConfig = {
    host: process.env.SMTP_HOST,
    port: process.env.SMTP_PORT,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM,
  },
  redisClient = null,
  getHealthStats = () => ({}),
  sendMailImpl = null,
  fetchImpl = fetch,
  localAuthStore = defaultLocalAuthStore,
} = {}) {
  const app = express();
  app.disable("x-powered-by");

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    next();
  });

  // Correlation ID + structured logging
  app.use((req, res, next) => {
    const startNs = process.hrtime.bigint();
    req.id = req.headers["x-request-id"] || crypto.randomUUID();
    req.log = logger.child({ requestId: req.id, entryPoint: "http" });
    res.setHeader("X-Request-Id", req.id);

    res.on("finish", () => {
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      const route = KNOWN_ROUTES.has(req.path) ? req.path : "other";
      req.log.info("http_request_completed", {
        method: req.method,
        route,
        statusCode: res.statusCode,
        durationMs: Math.round(durationSec * 1000),
      });
    });

    next();
  });

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || !allowedOrigins.length || allowedOrigins.includes(origin)) {
          return cb(null, true);
        }
        const err = new Error("Origin not allowed by CORS");
        err.status = 403;
        err.code = "CORS_FORBIDDEN";
        return cb(err);
      },
    })
  );

  app.use(express.json({ limit: "16kb" }));

  const generalLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
    prefix: "rl:api",
    redisClient,
  });

  const inviteLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 20,
    prefix: "rl:invite",
    redisClient,
  });

  app.use(generalLimiter);

  app.get("/", (_req, res) => {
    res.json({
      service: "CoDraft Collaboration Server",
      status: "ok",
      redis: Boolean(redisClient || process.env.REDIS_URL),
      authEnabled: Boolean(supabaseUrl && supabaseKey),
    });
  });

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      redis: Boolean(redisClient || process.env.REDIS_URL),
      authEnabled: Boolean(supabaseUrl && supabaseKey),
      ...getHealthStats(),
    });
  });

  app.post("/api/auth/signup", (req, res) => {
    try {
      const { email, password, fullName } = req.body || {};
      const result = localAuthStore.signupUser({ email, password, fullName });
      return res.status(201).json(result);
    } catch (err) {
      return sendError(
        res,
        err.status || 400,
        err.code || "SIGNUP_FAILED",
        err.message || "Could not create account."
      );
    }
  });

  app.post("/api/auth/login", (req, res) => {
    try {
      const { email, password } = req.body || {};
      const result = localAuthStore.loginUser({ email, password });
      return res.json(result);
    } catch (err) {
      return sendError(
        res,
        err.status || 401,
        err.code || "LOGIN_FAILED",
        err.message || "Invalid email or password."
      );
    }
  });

  app.get("/api/auth/session", (req, res) => {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    try {
      const user = localAuthStore.verifyLocalToken(token);
      return res.json({ user });
    } catch (err) {
      return sendError(res, 401, err.code || "UNAUTHORIZED", err.message || "Unauthorized");
    }
  });

  app.post("/api/auth/update-user", (req, res) => {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    try {
      const currentUser = localAuthStore.verifyLocalToken(token);
      const { password, data } = req.body || {};
      const user = localAuthStore.updateUser({ userId: currentUser.id, password, data });
      return res.json({ user });
    } catch (err) {
      return sendError(
        res,
        err.status || 401,
        err.code || "UPDATE_FAILED",
        err.message || "Could not update user."
      );
    }
  });

  app.get("/api/users/lookup", async (req, res) => {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return sendError(res, 401, "UNAUTHORIZED", "Authentication required.");
    }
    try {
      await verifyUserToken({ token, supabaseUrl, supabaseKey, fetchImpl, localAuthStore });
    } catch (authErr) {
      return sendError(res, 401, "UNAUTHORIZED", authErr.message || "Unauthorized");
    }
    const email = String(req.query.email || "").trim().toLowerCase();
    if (!email) {
      return sendError(res, 400, "VALIDATION_ERROR", "Email query parameter is required.");
    }
    const user = localAuthStore.findUserByEmail(email);
    return res.json({ user: user || null });
  });

  app.post("/api/send-invite", inviteLimiter, async (req, res) => {
    // Require authenticated user when Supabase auth is configured
    if (supabaseUrl && supabaseKey) {
      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      try {
        await verifyUserToken({ token, supabaseUrl, supabaseKey, fetchImpl, localAuthStore });
      } catch (authErr) {
        req.log.warn("invite_auth_failed", { reason: authErr.message });
        return sendError(res, 401, "UNAUTHORIZED", "Authentication required to send invites.");
      }
    }

    const validation = validateInvitePayload(req.body, allowedOrigins);
    if (!validation.ok) {
      return sendError(
        res,
        422,
        "VALIDATION_ERROR",
        "Invalid invitation payload.",
        validation.errors
      );
    }

    const { toEmail, inviterEmail, documentTitle, role, collabUrl } = validation.data;
    const { host, port, user, pass, from } = smtpConfig;

    if (!sendMailImpl && (!host || !user || !pass)) {
      req.log.info("invite_email_skipped", { reason: "smtp_not_configured" });
      return res.json({
        sent: false,
        configured: false,
        reason: "SMTP is not configured in server/.env",
      });
    }

    const safeTitle = escapeHtml(documentTitle);
    const safeInviter = escapeHtml(inviterEmail);
    const safeRole = escapeHtml(role);
    const safeUrl = escapeHtml(collabUrl);

    const mailMessage = {
      from: from || user,
      to: toEmail,
      subject: `${inviterEmail} invited you to collaborate on "${documentTitle}"`,
      text: [
        `${inviterEmail} invited you as ${role} on "${documentTitle}" in CoDraft.`,
        "",
        "Open the document to start collaborating:",
        collabUrl,
      ].join("\n"),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="margin-top: 0; color: #111827;">You're invited to collaborate on CoDraft</h2>
          <p style="color: #374151; line-height: 1.5;">
            <strong>${safeInviter}</strong> invited you as <strong>${safeRole}</strong> on
            <strong>"${safeTitle}"</strong>.
          </p>
          <p style="margin: 24px 0;">
            <a href="${safeUrl}" style="display: inline-block; padding: 12px 20px; background: #0f766e; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
              Open &amp; Start Collaborating
            </a>
          </p>
          <p style="color: #6b7280; font-size: 13px; word-break: break-all;">
            Or copy this link into your browser:<br />
            <a href="${safeUrl}">${safeUrl}</a>
          </p>
        </div>
      `,
    };

    try {
      if (sendMailImpl) {
        await sendMailImpl(mailMessage);
      } else {
        const numericPort = Number(port || 587);
        const transporter = nodemailer.createTransport({
          host,
          port: numericPort,
          secure: numericPort === 465,
          auth: { user, pass },
        });
        await transporter.sendMail(mailMessage);
      }

      req.log.info("invite_email_sent", { toEmail, role });
      return res.json({ sent: true, configured: true });
    } catch (err) {
      req.log.error("invite_email_failed", { error: err });
      return sendError(res, 502, "EMAIL_DELIVERY_FAILED", "Failed to deliver invitation email.");
    }
  });

  app.use((_req, res) => {
    return sendError(res, 404, "NOT_FOUND", "Endpoint not found.");
  });

  // Consistent error boundary (never expose stack traces)
  app.use((err, req, res, _next) => {
    if (err.type === "entity.parse.failed") {
      return sendError(res, 400, "INVALID_JSON", "Malformed JSON request body.");
    }
    if (err.status === 403 || err.code === "CORS_FORBIDDEN") {
      return sendError(res, 403, "CORS_FORBIDDEN", "Origin not allowed.");
    }
    req.log?.error("unhandled_http_error", { error: err });
    return sendError(res, 500, "INTERNAL_ERROR", "An unexpected server error occurred.");
  });

  return app;
}
