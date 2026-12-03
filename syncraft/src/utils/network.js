export function shouldUseHocuspocusWs(wsUrl = process.env.REACT_APP_WS_URL) {
  const trimmed = String(wsUrl || "").trim();
  if (!trimmed) return false;
  const isLocalTarget = /^(ws|wss):\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed);
  if (!isLocalTarget) return true;
  return process.env.REACT_APP_USE_LOCAL_WS === "true";
}

export function isLocalOnlyApiUrl(apiUrl = process.env.REACT_APP_API_URL) {
  const trimmed = String(apiUrl || "").trim();
  if (!trimmed) return true;
  const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed);
  if (!isLocalTarget) return false;
  if (typeof window === "undefined") return false;
  const host = window.location?.hostname || "";
  return host !== "localhost" && host !== "127.0.0.1";
}
