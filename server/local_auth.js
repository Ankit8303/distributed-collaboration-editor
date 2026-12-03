import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.join(__dirname, "data");
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString("hex");
}

function createAuthError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function toPublicUser(record) {
  return {
    id: record.id,
    email: record.email,
    user_metadata: {
      full_name: record.full_name || "",
      avatar_url: record.avatar_url || "",
    },
    created_at: record.created_at,
  };
}

export function createLocalAuthStore({
  dataDir = DEFAULT_DATA_DIR,
  tokenSecret = process.env.AUTH_TOKEN_SECRET,
} = {}) {
  const usersFile = path.join(dataDir, "users.json");
  const secretFile = path.join(dataDir, ".token_secret");
  let cachedSecret = tokenSecret || null;

  function ensureDir() {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  function getSecret() {
    if (cachedSecret) return cachedSecret;
    ensureDir();
    if (fs.existsSync(secretFile)) {
      cachedSecret = fs.readFileSync(secretFile, "utf8").trim();
      if (cachedSecret) return cachedSecret;
    }
    cachedSecret = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, cachedSecret, { mode: 0o600 });
    return cachedSecret;
  }

  function readUsers() {
    if (!fs.existsSync(usersFile)) return [];
    try {
      const raw = fs.readFileSync(usersFile, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeUsers(users) {
    ensureDir();
    fs.writeFileSync(usersFile, JSON.stringify(users, null, 2), "utf8");
  }

  function signToken(record) {
    const now = Date.now();
    const payload = {
      sub: record.id,
      email: record.email,
      full_name: record.full_name || "",
      avatar_url: record.avatar_url || "",
      iat: now,
      exp: now + TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
    return `local.${encoded}.${sig}`;
  }

  function buildSession(record) {
    const user = toPublicUser(record);
    return {
      user,
      session: {
        access_token: signToken(record),
        token_type: "bearer",
        user,
      },
    };
  }

  function signupUser({ email, password, fullName }) {
    const normalized = normalizeEmail(email);
    const trimmedName = String(fullName || "").trim();
    if (!trimmedName) {
      throw createAuthError(400, "VALIDATION_ERROR", "Full name is required.");
    }
    if (!normalized || !normalized.includes("@")) {
      throw createAuthError(400, "VALIDATION_ERROR", "Please enter a valid email address.");
    }
    if (typeof password !== "string" || password.length < 6) {
      throw createAuthError(400, "VALIDATION_ERROR", "Password must be at least 6 characters.");
    }

    const users = readUsers();
    if (users.some((u) => normalizeEmail(u.email) === normalized)) {
      throw createAuthError(
        409,
        "USER_EXISTS",
        "An account with this email already exists. Please sign in instead."
      );
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const record = {
      id: crypto.randomUUID(),
      email: normalized,
      full_name: trimmedName,
      avatar_url: "",
      salt,
      password_hash: hashPassword(password, salt),
      created_at: new Date().toISOString(),
    };
    users.push(record);
    writeUsers(users);
    return buildSession(record);
  }

  function loginUser({ email, password }) {
    const normalized = normalizeEmail(email);
    if (!normalized || typeof password !== "string" || !password) {
      throw createAuthError(400, "VALIDATION_ERROR", "Email and password are required.");
    }

    const users = readUsers();
    const record = users.find((u) => normalizeEmail(u.email) === normalized);
    if (!record) {
      throw createAuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const candidate = Buffer.from(hashPassword(password, record.salt), "hex");
    const expected = Buffer.from(record.password_hash, "hex");
    if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
      throw createAuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    return buildSession(record);
  }

  function verifyLocalToken(token) {
    if (typeof token !== "string" || !token.startsWith("local.")) {
      throw createAuthError(401, "UNAUTHORIZED", "Invalid session token.");
    }
    const parts = token.split(".");
    if (parts.length !== 3) {
      throw createAuthError(401, "UNAUTHORIZED", "Malformed session token.");
    }
    const [, encoded, sig] = parts;
    const expectedSig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw createAuthError(401, "UNAUTHORIZED", "Invalid session token signature.");
    }

    let payload;
    try {
      payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    } catch {
      throw createAuthError(401, "UNAUTHORIZED", "Invalid session token payload.");
    }

    if (!payload?.sub || !payload?.exp || Date.now() > payload.exp) {
      throw createAuthError(401, "UNAUTHORIZED", "Session expired. Please sign in again.");
    }

    const users = readUsers();
    const record = users.find((u) => u.id === payload.sub);
    if (record) {
      return toPublicUser(record);
    }
    return {
      id: payload.sub,
      email: payload.email || "",
      user_metadata: {
        full_name: payload.full_name || "",
        avatar_url: payload.avatar_url || "",
      },
    };
  }

  function updateUser({ userId, password, data }) {
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      throw createAuthError(404, "USER_NOT_FOUND", "User account not found.");
    }
    const record = { ...users[idx] };
    if (password !== undefined) {
      if (typeof password !== "string" || password.length < 6) {
        throw createAuthError(400, "VALIDATION_ERROR", "Password must be at least 6 characters.");
      }
      const salt = crypto.randomBytes(16).toString("hex");
      record.salt = salt;
      record.password_hash = hashPassword(password, salt);
    }
    if (data && typeof data === "object") {
      if (typeof data.full_name === "string") {
        record.full_name = data.full_name.trim();
      }
      if ("avatar_url" in data) {
        record.avatar_url = data.avatar_url || "";
      }
    }
    users[idx] = record;
    writeUsers(users);
    return toPublicUser(record);
  }

  function findUserByEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const record = readUsers().find((u) => normalizeEmail(u.email) === normalized);
    return record ? toPublicUser(record) : null;
  }

  return {
    signupUser,
    loginUser,
    verifyLocalToken,
    updateUser,
    findUserByEmail,
  };
}

export const defaultLocalAuthStore = createLocalAuthStore();
