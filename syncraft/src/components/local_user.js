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
