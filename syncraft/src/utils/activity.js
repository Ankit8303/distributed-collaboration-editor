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
}) {
  if (!actorId || !actionType || !summary) return;
  try {
    await supabase.from("document_activities").insert([
      {
        document_id: documentId,
        workspace_id: workspaceId,
        actor_id: actorId,
        actor_email: actorEmail || "",
        action_type: actionType,
        summary,
        metadata,
      },
    ]);
  } catch {
    // non-fatal best-effort audit trail
  }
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
