import { supabase } from "../components/supabase_client";

export function extractMentions(text) {
  if (!text) return [];
  const matches = text.match(/@([a-zA-Z0-9._+-]+(?:@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})?)/g) || [];
  const unique = new Set(matches.map((m) => m.slice(1).toLowerCase()));
  return Array.from(unique);
}

export async function logDocumentActivity({
  documentId = null,
  workspaceId = null,
  actorId,
  actorEmail,
  actionType,
  summary,
  metadata = {},
  ydoc = null,
}) {
  if (!actorId || !actionType || !summary) return null;
  const entry = {
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `act-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    document_id: documentId,
    workspace_id: workspaceId,
    actor_id: actorId,
    actor_email: actorEmail || "",
    action_type: actionType,
    summary,
    metadata,
    created_at: new Date().toISOString(),
  };

  if (ydoc) {
    try {
      ydoc.getMap("codraft-activities").set(entry.id, entry);
    } catch {
      // ignore Yjs map sync errors
    }
  }

  try {
    await supabase.from("document_activities").insert([entry]);
  } catch {
    // non-fatal best-effort audit trail
  }
  return entry;
}

export async function sendUserNotification({
  recipientId,
  senderId,
  senderEmail,
  documentId,
  documentTitle,
  role = "collaborator",
  eventType = "invite",
  message = null,
}) {
  if (!recipientId || recipientId === senderId) return;
  try {
    const payload = {
      recipient_id: recipientId,
      sender_id: senderId || null,
      sender_email: senderEmail || "Collaborator",
      document_id: documentId,
      document_title: documentTitle || "Untitled Document",
      role,
      is_read: false,
      event_type: eventType,
      message,
    };
    const { error } = await supabase.from("notifications").insert([payload]);
    if (error && String(error.message || "").includes("event_type")) {
      // Graceful fallback if Phase 5 notification columns aren't added yet
      await supabase.from("notifications").insert([
        {
          recipient_id: recipientId,
          sender_id: senderId || null,
          sender_email: senderEmail || "Collaborator",
          document_id: documentId,
          document_title: documentTitle || "Untitled Document",
          role,
          is_read: false,
        },
      ]);
    }
  } catch {
    // non-fatal notification failure
  }
}
