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
