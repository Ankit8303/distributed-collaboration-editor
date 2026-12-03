import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOCAL_DOCS_DIR = path.join(__dirname, "data", "docs");

export const DEMO_DOC_IDS = new Set(["syncdraft-demo-doc", "codraft-demo-doc"]);
const DEFAULT_FETCH_TIMEOUT_MS = 5000;

function getLocalDocPath(documentName, docsDir = DEFAULT_LOCAL_DOCS_DIR) {
  const safeName = Buffer.from(String(documentName || ""), "utf8").toString("base64url");
  return path.join(docsDir, `${safeName}.bin`);
}

function buildSupabaseHeaders(supabaseKey) {
  return {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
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

export async function verifyDocumentAccess({ documentName } = {}) {
  if (DEMO_DOC_IDS.has(documentName)) {
    return { allowed: true, readOnly: false, role: "demo", isDemo: true };
  }
  return { allowed: true, readOnly: false, role: "editor" };
}

export async function loadDocumentContent({
  documentName,
  supabaseUrl,
  supabaseKey,
  fetchImpl = fetch,
  localDocsDir = DEFAULT_LOCAL_DOCS_DIR,
}) {
  if (DEMO_DOC_IDS.has(documentName)) {
    return null;
  }

  if (!supabaseUrl || !supabaseKey) {
    const filePath = getLocalDocPath(documentName, localDocsDir);
    if (!fs.existsSync(filePath)) return null;
    try {
      return new Uint8Array(fs.readFileSync(filePath));
    } catch {
      return null;
    }
  }

  const res = await fetchWithTimeout(
    fetchImpl,
    `${supabaseUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentName)}&select=content`,
    { headers: buildSupabaseHeaders(supabaseKey) }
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
  fetchImpl = fetch,
  localDocsDir = DEFAULT_LOCAL_DOCS_DIR,
}) {
  if (DEMO_DOC_IDS.has(documentName)) {
    return false;
  }

  if (!supabaseUrl || !supabaseKey) {
    try {
      fs.mkdirSync(localDocsDir, { recursive: true });
      fs.writeFileSync(getLocalDocPath(documentName, localDocsDir), Buffer.from(updateUint8Array));
      return true;
    } catch {
      return false;
    }
  }

  const base64 = Buffer.from(updateUint8Array).toString("base64");
  const res = await fetchWithTimeout(
    fetchImpl,
    `${supabaseUrl}/rest/v1/documents?id=eq.${encodeURIComponent(documentName)}`,
    {
      method: "PATCH",
      headers: {
        ...buildSupabaseHeaders(supabaseKey),
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ content: base64 }),
    }
  );
  return res.ok;
}
