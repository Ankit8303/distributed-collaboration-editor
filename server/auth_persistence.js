import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultLocalAuthStore } from "./local_auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOCAL_DOCS_DIR = path.join(__dirname, "data", "docs");

export const DEMO_DOC_IDS = new Set(["syncdraft-demo-doc", "codraft-demo-doc"]);
const DEFAULT_FETCH_TIMEOUT_MS = 5000;

function getLocalDocPath(documentName, docsDir = DEFAULT_LOCAL_DOCS_DIR) {
  const safeName = Buffer.from(String(documentName || ""), "utf8").toString("base64url");
  return path.join(docsDir, `${safeName}.bin`);
}

function buildSupabaseHeaders(supabaseKey, bearerToken) {
  return {
    apikey: supabaseKey,
    Authorization: `Bearer ${bearerToken || supabaseKey}`,
    "Content-Type": "application/json",
  };
}

function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const signal =
    options.signal ||
    (typeof AbortSignal !== "undefined" && AbortSignal.timeout
      ? AbortSignal.timeout(timeoutMs)
      : undefined);
  return fetchImpl(url, { ...options, ...(signal ? { signal } : {}) });
}

export async function verifyUserToken({
  token,
  supabaseUrl,
  supabaseKey,
  fetchImpl = fetch,
  localAuthStore = defaultLocalAuthStore,
}) {
  if (typeof token === "string" && token.startsWith("local.")) {
    const user = localAuthStore.verifyLocalToken(token);
    return { skipped: false, user };
  }
  if (!supabaseUrl || !supabaseKey) {
    return { skipped: true, user: null };
  }
  if (!token) {
    throw new Error("Unauthorized: authentication token required");
  }

  const userRes = await fetchWithTimeout(fetchImpl, `${supabaseUrl}/auth/v1/user`, {
    headers: buildSupabaseHeaders(supabaseKey, token),
  });
  if (!userRes.ok) {
    throw new Error("Unauthorized: invalid or expired session token");
  }
  const user = await userRes.json();
  if (!user?.id) {
    throw new Error("Unauthorized: user not found");
  }
  return { skipped: false, user };
}

export async function verifyDocumentAccess({
  token,
  documentName,
  supabaseUrl,
  supabaseKey,
  fetchImpl = fetch,
  localAuthStore = defaultLocalAuthStore,
}) {
  if (DEMO_DOC_IDS.has(documentName)) {
    return { allowed: true, readOnly: false, role: "demo", isDemo: true };
  }

  if (typeof token === "string" && token.startsWith("local.")) {
    const user = localAuthStore.verifyLocalToken(token);
    return { allowed: true, readOnly: false, role: "owner", user, token };
  }

  if (!supabaseUrl || !supabaseKey) {
    return { allowed: true, readOnly: false, role: "unconfigured", skipped: true };
  }

  const headers = buildSupabaseHeaders(supabaseKey, token);

  if (!token) {
    const pubRes = await fetchWithTimeout(
      fetchImpl,
      `${supabaseUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentName)}&select=id,is_public`,
      { headers: buildSupabaseHeaders(supabaseKey) }
    );
    if (pubRes.ok) {
      const rows = await pubRes.json();
      if (rows?.[0]?.is_public) {
        return { allowed: true, readOnly: true, role: "public_viewer" };
      }
    }
    throw new Error("Unauthorized: authentication token required");
  }

  // Run user verification and document metadata lookup in parallel to reduce connection RTT
  const [{ user }, docRes] = await Promise.all([
    verifyUserToken({ token, supabaseUrl, supabaseKey, fetchImpl }),
    fetchWithTimeout(
      fetchImpl,
      `${supabaseUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentName)}&select=*`,
      { headers }
    ),
  ]);

  if (!docRes.ok) {
    throw new Error("Forbidden: unable to verify document permissions");
  }
  const docs = await docRes.json();
  const doc = docs?.[0];

  if (doc?.owner_id === user.id) {
    return { allowed: true, readOnly: false, role: "owner", user, token };
  }

  const collabRes = await fetchWithTimeout(
    fetchImpl,
    `${supabaseUrl}/rest/v1/collaborators?document_id=eq.${encodeURIComponent(documentName)}&user_id=eq.${encodeURIComponent(user.id)}&select=role`,
    { headers }
  );
  if (collabRes.ok) {
    const collabs = await collabRes.json();
    const role = collabs?.[0]?.role;
    if (role === "editor") {
      return { allowed: true, readOnly: false, role: "editor", user, token };
    }
    if (role === "viewer") {
      return { allowed: true, readOnly: true, role: "viewer", user, token };
    }
  }

  if (doc?.is_public) {
    return { allowed: true, readOnly: true, role: "public_viewer", user, token };
  }

  throw new Error("Forbidden: you do not have access to this document");
}

export async function loadDocumentContent({
  documentName,
  supabaseUrl,
  supabaseKey,
  token,
  fetchImpl = fetch,
  localDocsDir = DEFAULT_LOCAL_DOCS_DIR,
}) {
  if (DEMO_DOC_IDS.has(documentName)) {
    return null;
  }

  if (typeof token === "string" && token.startsWith("local.")) {
    const filePath = getLocalDocPath(documentName, localDocsDir);
    if (!fs.existsSync(filePath)) return null;
    try {
      return new Uint8Array(fs.readFileSync(filePath));
    } catch {
      return null;
    }
  }

  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  const res = await fetchWithTimeout(
    fetchImpl,
    `${supabaseUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentName)}&select=content`,
    { headers: buildSupabaseHeaders(supabaseKey, token) }
  );
  if (!res.ok) return null;

  const rows = await res.json();
  const base64 = rows?.[0]?.content;
  if (!base64) return null;

  return new Uint8Array(Buffer.from(base64, "base64"));
}

export async function storeDocumentContent({
  documentName,
  updateUint8Array,
  supabaseUrl,
  supabaseKey,
  token,
  fetchImpl = fetch,
  localDocsDir = DEFAULT_LOCAL_DOCS_DIR,
}) {
  if (!token || DEMO_DOC_IDS.has(documentName)) {
    return false;
  }

  if (typeof token === "string" && token.startsWith("local.")) {
    try {
      fs.mkdirSync(localDocsDir, { recursive: true });
      fs.writeFileSync(getLocalDocPath(documentName, localDocsDir), Buffer.from(updateUint8Array));
      return true;
    } catch {
      return false;
    }
  }

  if (!supabaseUrl || !supabaseKey) {
    return false;
  }

  const base64 = Buffer.from(updateUint8Array).toString("base64");
  const res = await fetchWithTimeout(
    fetchImpl,
    `${supabaseUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentName)}`,
    {
      method: "PATCH",
      headers: {
        ...buildSupabaseHeaders(supabaseKey, token),
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ content: base64 }),
    }
  );
  return res.ok;
}
