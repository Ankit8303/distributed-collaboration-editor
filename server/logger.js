const REDACTED_KEYS = new Set([
  "token",
  "access_token",
  "authorization",
  "password",
  "smtp_pass",
  "service_role_key",
]);

function maskEmail(value) {
  if (typeof value !== "string" || !value.includes("@")) return value;
  const [local, domain] = value.split("@");
  if (!local) return `***@${domain}`;
  return `${local[0]}***@${domain}`;
}

function sanitizeFields(fields = {}) {
  const clean = {};
  for (const [key, val] of Object.entries(fields)) {
    const lower = key.toLowerCase();
    if (REDACTED_KEYS.has(lower)) {
      clean[key] = "[REDACTED]";
    } else if (lower.includes("email")) {
      clean[key] = maskEmail(val);
    } else if (val instanceof Error) {
      clean[key] = { name: val.name, message: val.message };
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

function emit(level, event, fields = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...sanitizeFields(fields),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export function createLogger(baseFields = {}) {
  const sanitizedBase = sanitizeFields(baseFields);
  return {
    info: (event, fields) => emit("info", event, { ...sanitizedBase, ...fields }),
    warn: (event, fields) => emit("warn", event, { ...sanitizedBase, ...fields }),
    error: (event, fields) => emit("error", event, { ...sanitizedBase, ...fields }),
    child: (extraFields = {}) => createLogger({ ...sanitizedBase, ...extraFields }),
  };
}

export const logger = createLogger({ service: "codraft-server" });
