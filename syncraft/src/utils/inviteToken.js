function toBase64Url(str) {
  const bytes =
    typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(str)
      : Buffer.from(str, "utf8");
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(binary, "binary").toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(base64url) {
  const padded = String(base64url || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(String(base64url || "").length / 4) * 4, "=");
  const binary =
    typeof atob === "function"
      ? atob(padded)
      : Buffer.from(padded, "base64").toString("binary");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return typeof TextDecoder !== "undefined"
    ? new TextDecoder().decode(bytes)
    : Buffer.from(bytes).toString("utf8");
}

export function encodeInviteToken({
  id,
  documentId,
  role = "viewer",
  expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000,
} = {}) {
  if (!documentId) return "";
  const tokenId =
    id ||
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10));
  const payload = {
    id: tokenId,
    d: documentId,
    r: role === "editor" ? "editor" : "viewer",
    e: Number(expiresAt) || Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  return `inv1.${toBase64Url(JSON.stringify(payload))}`;
}

export function deterministicUuidFromKey(input) {
  const str = String(input || "").trim().toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (ch + 7), 0x27d4eb2f) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    h3.toString(16).padStart(8, "0") +
    h4.toString(16).padStart(8, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function decodeInviteToken(token) {
  if (typeof token !== "string" || !token.startsWith("inv1.")) return null;
  try {
    const raw = fromBase64Url(token.slice(5));
    const parsed = JSON.parse(raw);
    if (!parsed?.d) return null;
    return {
      id: parsed.id || "",
      documentId: String(parsed.d),
      role: parsed.r === "editor" ? "editor" : "viewer",
      expiresAt: parsed.e ? Number(parsed.e) : null,
    };
  } catch {
    return null;
  }
}
