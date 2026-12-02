import "dotenv/config";
import { Server } from "@hocuspocus/server";
import { Redis as HocusRedis } from "@hocuspocus/extension-redis";
import Redis from "ioredis";
import * as Y from "yjs";
import { logger } from "./logger.js";
import { createHttpApp } from "./app.js";
import {
  verifyDocumentAccess,
  loadDocumentContent,
  storeDocumentContent,
} from "./auth_persistence.js";

const PORT = Number(process.env.PORT || 1234);
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS || "http://localhost:3000";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

const allowedOrigins = ALLOWED_ORIGINS
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

let lastAutoSaveAt = null;
let autoSaveCount = 0;

let redis = null;
const extensions = [];
if (process.env.REDIS_URL) {
  redis = new Redis(process.env.REDIS_URL, {
    ...(process.env.REDIS_URL.startsWith("rediss://") ? { tls: {} } : {}),
    enableReadyCheck: false,
  });
  redis.on("connect", () => logger.info("redis_connected"));
  redis.on("error", (err) => logger.error("redis_error", { error: err }));
  extensions.push(new HocusRedis({ redis }));
}

const server = new Server({
  port: PORT,
  debounce: 2000,
  maxDebounce: 10000,
  extensions,
  async onAuthenticate({ token, documentName, connectionConfig }) {
    const access = await verifyDocumentAccess({
      token,
      documentName,
      supabaseUrl: SUPABASE_URL,
      supabaseKey: SUPABASE_KEY,
    });
    if (access.readOnly) {
      connectionConfig.readOnly = true;
    }
    logger.info("ws_authenticated", {
      documentName,
      role: access.role,
      readOnly: Boolean(access.readOnly),
    });
    return {
      token: access.token || null,
      user: access.user || null,
      role: access.role,
      readOnly: Boolean(access.readOnly),
    };
  },
  async onLoadDocument({ documentName, document, context }) {
    if (!document.isEmpty) return;
    const update = await loadDocumentContent({
      documentName,
      supabaseUrl: SUPABASE_URL,
      supabaseKey: SUPABASE_KEY,
      token: context?.token,
    });
    if (update && update.byteLength > 0) {
      Y.applyUpdate(document, update);
      logger.info("document_loaded_from_store", { documentName, bytes: update.byteLength });
    }
  },
  async onStoreDocument({ documentName, document, context }) {
    if (context?.readOnly || !context?.token) return;
    const startNs = process.hrtime.bigint();
    try {
      const update = Y.encodeStateAsUpdate(document);
      const saved = await storeDocumentContent({
        documentName,
        updateUint8Array: update,
        supabaseUrl: SUPABASE_URL,
        supabaseKey: SUPABASE_KEY,
        token: context.token,
      });
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;

      if (saved) {
        autoSaveCount += 1;
        lastAutoSaveAt = new Date().toISOString();
        logger.info("document_autosaved", {
          documentName,
          bytes: update.byteLength,
          durationMs: Math.round(durationSec * 1000),
        });
      } else {
        logger.warn("document_autosave_rejected", { documentName });
      }
    } catch (err) {
      logger.error("document_autosave_error", { documentName, error: err });
    }
  },
  async onConnect({ request, documentName }) {
    const origin = request.headers.origin;
    if (allowedOrigins.length && origin && !allowedOrigins.includes(origin)) {
      logger.warn("ws_origin_rejected", { origin, documentName });
      throw new Error("Origin not allowed");
    }
    logger.info("ws_connected", { documentName });
  },
  async onDisconnect({ documentName }) {
    logger.info("ws_disconnected", { documentName });
  },
  async onRequest({ request, response }) {
    await new Promise((resolve) => {
      response.on("finish", resolve);
      response.on("close", resolve);
      app(request, response);
    });
    return Promise.reject();
  },
});

const app = createHttpApp({
  allowedOrigins,
  supabaseUrl: SUPABASE_URL,
  supabaseKey: SUPABASE_KEY,
  redisClient: redis,
  getHealthStats: () => ({
    rooms: server.hocuspocus.documents.size,
    connections: server.hocuspocus.getConnectionsCount(),
    autoSaveCount,
    lastAutoSaveAt,
  }),
});

server.listen().then(() => {
  logger.info("server_started", { port: PORT, redis: Boolean(redis) });
});

async function shutdown(signal) {
  logger.info("server_shutting_down", { signal });
  try {
    await server.destroy();
    if (redis) await redis.quit();
  } catch (err) {
    logger.error("server_shutdown_error", { error: err });
  } finally {
    process.exit(0);
  }
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
