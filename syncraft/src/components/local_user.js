const LOCAL_USER_STORAGE_KEY = "codraft-local-user-v1";

export const DEFAULT_LOCAL_USER = {
  id: "local-user",
  email: "user@codraft.local",
  user_metadata: {
    full_name: "CoDraft User",
    avatar_url: "",
  },
};

const userListeners = new Set();

function cloneDefaultUser() {
  return {
    ...DEFAULT_LOCAL_USER,
    user_metadata: { ...DEFAULT_LOCAL_USER.user_metadata },
  };
}

export function getLocalUser() {
  try {
    const raw = localStorage.getItem(LOCAL_USER_STORAGE_KEY);
    if (!raw) return cloneDefaultUser();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return cloneDefaultUser();
    return {
      id: parsed.id || DEFAULT_LOCAL_USER.id,
      email: parsed.email || DEFAULT_LOCAL_USER.email,
      user_metadata: {
        full_name:
          parsed.user_metadata?.full_name ??
          DEFAULT_LOCAL_USER.user_metadata.full_name,
        avatar_url:
          parsed.user_metadata?.avatar_url ??
          DEFAULT_LOCAL_USER.user_metadata.avatar_url,
      },
    };
  } catch {
    return cloneDefaultUser();
  }
}

export function updateLocalUser({ email, data } = {}) {
  const current = getLocalUser();
  const next = {
    ...current,
    ...(typeof email === "string" && email.trim()
      ? { email: email.trim().toLowerCase() }
      : {}),
    user_metadata: {
      ...current.user_metadata,
      ...(data && typeof data === "object" ? data : {}),
    },
  };

  try {
    localStorage.setItem(LOCAL_USER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }

  userListeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore listener errors
    }
  });

  return next;
}

export function subscribeLocalUser(callback) {
  if (typeof callback === "function") {
    userListeners.add(callback);
  }
  return () => {
    userListeners.delete(callback);
  };
}

const COLLAB_ADJECTIVES = [
  "Amber",
  "Azure",
  "Cobalt",
  "Copper",
  "Coral",
  "Crimson",
  "Emerald",
  "Golden",
  "Indigo",
  "Jade",
  "Onyx",
  "Ruby",
  "Sage",
  "Silver",
  "Teal",
  "Violet",
];

const COLLAB_NOUNS = [
  "Bear",
  "Deer",
  "Fox",
  "Hare",
  "Hawk",
  "Ibex",
  "Kite",
  "Lark",
  "Lynx",
  "Orca",
  "Owl",
  "Puma",
  "Seal",
  "Swan",
  "Wolf",
  "Wren",
];

export const COLLAB_COLORS = [
  "#0f766e",
  "#1d4ed8",
  "#7c3aed",
  "#be123c",
  "#b45309",
  "#047857",
  "#4338ca",
  "#c2410c",
  "#0369a1",
  "#6d28d9",
  "#9f1239",
  "#15803d",
];

export function pickColorFromString(value) {
  const str = String(value || "codraft");
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (str.charCodeAt(i) + ((hash << 5) - hash)) | 0;
  }
  return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length];
}

export function generateCollaboratorIdentity(excludeNames = []) {
  const excluded = new Set(
    (excludeNames || []).map((n) => String(n || "").trim().toLowerCase()).filter(Boolean)
  );

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const adj = COLLAB_ADJECTIVES[Math.floor(Math.random() * COLLAB_ADJECTIVES.length)];
    const noun = COLLAB_NOUNS[Math.floor(Math.random() * COLLAB_NOUNS.length)];
    const candidate = `${adj} ${noun}`;
    if (!excluded.has(candidate.toLowerCase())) {
      return {
        name: candidate,
        color: pickColorFromString(`${candidate}-${attempt}-${Math.random()}`),
      };
    }
  }

  const fallbackName = `Guest ${Math.floor(100 + Math.random() * 900)}`;
  return {
    name: fallbackName,
    color: pickColorFromString(fallbackName),
  };
}

function getTabIdentityKey(docId) {
  return `codraft-tab-identity-${docId || "default"}`;
}

export function updateTabCollaboratorIdentity(docId, identity) {
  if (!identity?.name) return;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(getTabIdentityKey(docId), JSON.stringify(identity));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getTabCollaboratorIdentity({ user, docId, isCollabLink = false } = {}) {
  const key = getTabIdentityKey(docId);
  try {
    if (typeof sessionStorage !== "undefined") {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.name && parsed?.color) {
          return parsed;
        }
      }
    }
  } catch {
    // ignore storage read errors
  }

  const customFullName = String(user?.user_metadata?.full_name || "").trim();
  const hasCustomName =
    Boolean(customFullName) && customFullName !== DEFAULT_LOCAL_USER.user_metadata.full_name;
  const hasCustomEmail =
    Boolean(user?.email) &&
    user.email !== DEFAULT_LOCAL_USER.email &&
    user.email !== "Guest Viewer";

  let identity;
  if (!isCollabLink && (hasCustomName || hasCustomEmail)) {
    const displayName = hasCustomName ? customFullName : user.email;
    identity = {
      name: displayName,
      color: pickColorFromString(displayName),
    };
  } else {
    identity = generateCollaboratorIdentity();
  }

  updateTabCollaboratorIdentity(docId, identity);
  return identity;
}
