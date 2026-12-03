import { logDocumentActivity, sendUserNotification } from "./activity";

/**
 * Parses an active `@query` immediately before the cursor in plain text.
 * Returns `{ query, rawLength }` or null when no mention query is active.
 */
export function parseActiveMention(textBefore) {
  if (typeof textBefore !== "string" || !textBefore) return null;
  const match = textBefore.match(/(?:^|\s)(@([a-zA-Z0-9._-]*(?: [a-zA-Z0-9._-]+)?))$/);
  if (!match) return null;
  return {
    query: (match[2] || "").toLowerCase(),
    rawLength: match[1].length,
  };
}

/**
 * Merges document collaborators, workspace members, and live awareness peers
 * into a deduplicated mention candidate list.
 */
export function mergeMentionCandidates({
  dbCollaborators = [],
  workspaceMembers = [],
  awarenessStates = null,
  localClientId = null,
} = {}) {
  const byKey = new Map();

  const addCandidate = (entry) => {
    const label = String(entry?.label || entry?.email || "").trim();
    if (!label) return;
    const key = label.toLowerCase();
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        id: entry.id || entry.user_id || `mention-${key}`,
        user_id: entry.user_id || null,
        label,
        email: label,
        role: entry.role || "collaborator",
        color: entry.color || "#0f766e",
        isLivePeer: Boolean(entry.isLivePeer),
        isBroadcast: Boolean(entry.isBroadcast),
      });
    } else {
      byKey.set(key, {
        ...prev,
        isLivePeer: prev.isLivePeer || Boolean(entry.isLivePeer),
        color: entry.color || prev.color,
        user_id: prev.user_id || entry.user_id || null,
      });
    }
  };

  if (awarenessStates && typeof awarenessStates.forEach === "function") {
    awarenessStates.forEach((state, clientId) => {
      if (localClientId !== null && clientId === localClientId) return;
      const name = state?.user?.name;
      if (name) {
        addCandidate({
          id: `peer-${clientId}`,
          user_id: `peer-${clientId}`,
          label: name,
          role: "live peer",
          color: state?.user?.color || "#0f766e",
          isLivePeer: true,
        });
      }
    });
  }

  (dbCollaborators || []).forEach((c) => {
    addCandidate({
      id: c.user_id || c.email,
      user_id: c.user_id,
      label: c.email,
      role: c.role || "collaborator",
    });
  });

  (workspaceMembers || []).forEach((m) => {
    addCandidate({
      id: m.user_id || m.user_email || m.id,
      user_id: m.user_id,
      label: m.user_email || m.user_id,
      role: m.role || "member",
    });
  });

  addCandidate({
    id: "mention-everyone",
    label: "everyone",
    role: "notify all peers",
    color: "#2563eb",
    isBroadcast: true,
  });

  return Array.from(byKey.values());
}

/**
 * Filters mention candidates against a query string.
 */
export function filterMentionCandidates(candidates, query = "", limit = 6) {
  const normalized = String(query || "").trim().toLowerCase();
  return (candidates || [])
    .filter((c) => !normalized || String(c.label || "").toLowerCase().includes(normalized))
    .slice(0, limit);
}

/**
 * Sends live Yjs + persistent DB mention notifications for tagged users.
 */
export async function dispatchMentionNotifications({
  ydoc = null,
  documentId,
  documentTitle = "Untitled Document",
  senderId = "local-user",
  senderName = "Collaborator",
  candidates = [],
  excerpt = "",
  sourceLabel = "document",
}) {
  if (!documentId || !Array.isArray(candidates) || candidates.length === 0) return;

  const snippet = String(excerpt || "").trim().slice(0, 90);
  const notifMap = ydoc ? ydoc.getMap("codraft-notifications") : null;

  for (const candidate of candidates) {
    const label = String(candidate?.label || candidate?.email || "").trim();
    if (!label) continue;

    const isBroadcast = Boolean(candidate?.isBroadcast) || label.toLowerCase() === "everyone";
    const msg = snippet
      ? `${senderName} tagged @${label} in "${documentTitle}" (${sourceLabel}): ${snippet}`
      : `${senderName} tagged @${label} in "${documentTitle}" (${sourceLabel})`;

    if (!isBroadcast && candidate.user_id && candidate.user_id !== senderId && !String(candidate.user_id).startsWith("peer-")) {
      await sendUserNotification({
        recipientId: candidate.user_id,
        senderId,
        senderEmail: senderName,
        documentId,
        documentTitle,
        role: candidate.role || "collaborator",
        eventType: "mention",
        message: msg,
      });
    }

    if (notifMap && label.toLowerCase() !== String(senderName || "").trim().toLowerCase()) {
      try {
        const id =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `notif-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
        notifMap.set(id, {
          id,
          document_id: documentId,
          document_title: documentTitle || "Untitled Document",
          sender_id: senderId || "local-user",
          sender_email: senderName || "Collaborator",
          target_name: isBroadcast ? "*" : label,
          role: candidate.role || "collaborator",
          event_type: "mention",
          message: msg,
          link: `/collab/${documentId}`,
          is_read: false,
          created_at: new Date().toISOString(),
        });
      } catch {
        // ignore Yjs notification sync errors
      }
    }
  }

  await logDocumentActivity({
    documentId,
    actorId: senderId,
    actorEmail: senderName,
    actionType: "user_mentioned",
    summary: `${senderName} mentioned ${candidates.map((c) => `@${c.label}`).join(", ")} in ${sourceLabel}`,
    ydoc,
  });
}
