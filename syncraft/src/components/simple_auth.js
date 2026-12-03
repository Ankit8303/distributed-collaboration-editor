const SESSION_STORAGE_KEY = "codraft-simple-session";
const USERS_STORAGE_KEY = "codraft-simple-users";
const API_TIMEOUT_MS = 5000;

const authListeners = new Set();

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function generateId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `u-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function getRandomSalt() {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function hashPasswordLocal(password, salt) {
  const input = `${salt}:${String(password)}`;
  if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0");
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    if (value === null || value === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // ignore storage quota errors
  }
}

function notifyListeners(event, session) {
  authListeners.forEach((cb) => {
    try {
      cb(event, session);
    } catch {
      // ignore listener errors
    }
  });
}

function getApiUrl() {
  return String(process.env.REACT_APP_API_URL || "").replace(/\/+$/, "");
}

async function callAuthApi(path, { method = "GET", body, token } = {}) {
  const apiUrl = getApiUrl();
  if (!apiUrl || typeof fetch !== "function") {
    throw new TypeError("API unavailable");
  }
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), API_TIMEOUT_MS) : null;
  try {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${apiUrl}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(controller ? { signal: controller.signal } : {}),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, json };
  } finally {
    if (timer) clearTimeout(timer);
  }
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

function saveSession(session, event = "SIGNED_IN") {
  writeJson(SESSION_STORAGE_KEY, session);
  notifyListeners(event, session);
}

export function getStoredSession() {
  const session = readJson(SESSION_STORAGE_KEY, null);
  return session?.user ? session : null;
}

export const simpleAuth = {
  async getSession() {
    return { data: { session: getStoredSession() }, error: null };
  },

  async getUser() {
    const session = getStoredSession();
    return { data: { user: session?.user || null }, error: null };
  },

  onAuthStateChange(callback) {
    if (typeof callback === "function") {
      authListeners.add(callback);
    }
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            authListeners.delete(callback);
          },
        },
      },
    };
  },

  async signUp({ email, password, options } = {}) {
    const normalizedEmail = normalizeEmail(email);
    const fullName = String(options?.data?.full_name || "").trim();
    if (!fullName) {
      return { data: { user: null, session: null }, error: { message: "Please enter your full name." } };
    }
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      return { data: { user: null, session: null }, error: { message: "Please enter a valid email address." } };
    }
    if (typeof password !== "string" || password.length < 6) {
      return {
        data: { user: null, session: null },
        error: { message: "Password must be at least 6 characters." },
      };
    }

    try {
      const apiRes = await callAuthApi("/api/auth/signup", {
        method: "POST",
        body: { email: normalizedEmail, password, fullName },
      });
      if (!apiRes.ok) {
        return {
          data: { user: null, session: null },
          error: { message: apiRes.json?.error?.message || "Could not create account." },
        };
      }
      const { user, session } = apiRes.json;
      saveSession(session, "SIGNED_IN");
      return { data: { user, session }, error: null };
    } catch {
      // Server offline/unreachable: fall back to browser localStorage auth
    }

    const users = readJson(USERS_STORAGE_KEY, []);
    if (users.some((u) => normalizeEmail(u.email) === normalizedEmail)) {
      return {
        data: { user: null, session: null },
        error: { message: "An account with this email already exists. Please sign in instead." },
      };
    }

    const salt = getRandomSalt();
    const passwordHash = await hashPasswordLocal(password, salt);
    const record = {
      id: generateId(),
      email: normalizedEmail,
      full_name: fullName,
      avatar_url: "",
      salt,
      passwordHash,
      created_at: new Date().toISOString(),
    };
    users.push(record);
    writeJson(USERS_STORAGE_KEY, users);

    const user = toPublicUser(record);
    const session = {
      access_token: `local.browser.${record.id}`,
      token_type: "bearer",
      user,
    };
    saveSession(session, "SIGNED_IN");
    return { data: { user, session }, error: null };
  },

  async signInWithPassword({ email, password } = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail || !password) {
      return {
        data: { user: null, session: null },
        error: { message: "Please enter both email and password." },
      };
    }

    let apiAttempted = false;
    try {
      const apiRes = await callAuthApi("/api/auth/login", {
        method: "POST",
        body: { email: normalizedEmail, password },
      });
      apiAttempted = true;
      if (apiRes.ok) {
        const { user, session } = apiRes.json;
        saveSession(session, "SIGNED_IN");
        return { data: { user, session }, error: null };
      }
    } catch {
      // Server offline/unreachable: fall back to localStorage users
    }

    const users = readJson(USERS_STORAGE_KEY, []);
    const record = users.find((u) => normalizeEmail(u.email) === normalizedEmail);
    if (!record) {
      return {
        data: { user: null, session: null },
        error: {
          message: apiAttempted
            ? "Invalid email or password."
            : "Invalid email or password.",
        },
      };
    }

    const candidateHash = await hashPasswordLocal(password, record.salt);
    if (candidateHash !== record.passwordHash) {
      return {
        data: { user: null, session: null },
        error: { message: "Invalid email or password." },
      };
    }

    // If user originally signed up offline while the backend was unreachable,
    // sync their account to the server now so WebSocket live sync gets a signed token.
    if (apiAttempted) {
      try {
        const syncRes = await callAuthApi("/api/auth/signup", {
          method: "POST",
          body: {
            email: normalizedEmail,
            password,
            fullName: record.full_name || normalizedEmail.split("@")[0],
          },
        });
        if (syncRes.ok && syncRes.json?.session) {
          saveSession(syncRes.json.session, "SIGNED_IN");
          return { data: syncRes.json, error: null };
        }
      } catch {
        // Ignore and continue with local session
      }
    }

    const user = toPublicUser(record);
    const session = {
      access_token: `local.browser.${record.id}`,
      token_type: "bearer",
      user,
    };
    saveSession(session, "SIGNED_IN");
    return { data: { user, session }, error: null };
  },

  async updateUser({ password, data } = {}) {
    const session = getStoredSession();
    if (!session?.user) {
      return { data: { user: null }, error: { message: "Not authenticated." } };
    }

    if (session.access_token && !session.access_token.startsWith("local.browser.")) {
      try {
        const apiRes = await callAuthApi("/api/auth/update-user", {
          method: "POST",
          token: session.access_token,
          body: { password, data },
        });
        if (!apiRes.ok) {
          return {
            data: { user: null },
            error: { message: apiRes.json?.error?.message || "Could not update account." },
          };
        }
        const updatedSession = { ...session, user: apiRes.json.user };
        saveSession(updatedSession, "USER_UPDATED");
        return { data: { user: apiRes.json.user }, error: null };
      } catch {
        // Fall through to local update if server unreachable
      }
    }

    const users = readJson(USERS_STORAGE_KEY, []);
    const idx = users.findIndex((u) => u.id === session.user.id);
    let nextUser = {
      ...session.user,
      user_metadata: {
        ...(session.user.user_metadata || {}),
        ...(data || {}),
      },
    };

    if (idx !== -1) {
      const updated = { ...users[idx] };
      if (password !== undefined) {
        if (typeof password !== "string" || password.length < 6) {
          return {
            data: { user: null },
            error: { message: "Password must be at least 6 characters." },
          };
        }
        const salt = getRandomSalt();
        updated.salt = salt;
        updated.passwordHash = await hashPasswordLocal(password, salt);
      }
      if (data && typeof data === "object") {
        if (typeof data.full_name === "string") updated.full_name = data.full_name.trim();
        if ("avatar_url" in data) updated.avatar_url = data.avatar_url || "";
      }
      users[idx] = updated;
      writeJson(USERS_STORAGE_KEY, users);
      nextUser = toPublicUser(updated);
    }

    const updatedSession = { ...session, user: nextUser };
    saveSession(updatedSession, "USER_UPDATED");
    return { data: { user: nextUser }, error: null };
  },

  async signOut() {
    saveSession(null, "SIGNED_OUT");
    return { error: null };
  },
};
