import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "./supabase_client";
import { isLocalOnlyApiUrl } from "../utils/network";
import { logDocumentActivity, sendUserNotification } from "../utils/activity";
import "./InviteCollaborator.css";

const API_URL = process.env.REACT_APP_API_URL || "http://localhost:1234";

export default function InviteCollaborator({ documentId, documentTitle, inviterEmail }) {
  const [showModal, setShowModal] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });
  const [collaborators, setCollaborators] = useState([]);
  const [loadingCollabs, setLoadingCollabs] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [publicSupported, setPublicSupported] = useState(true);
  const [inviteLinks, setInviteLinks] = useState([]);
  const [inviteLinkRole, setInviteLinkRole] = useState("viewer");
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState(null);
  const emailInputRef = useRef(null);

  useEffect(() => {
    if (!showModal) return;
    emailInputRef.current?.focus();
    const handleEsc = (e) => {
      if (e.key === "Escape") setShowModal(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [showModal]);

  const collabUrl = `${window.location.origin}/collab/${documentId}`;

  const fetchCollaboratorsAndSettings = useCallback(async () => {
    if (!documentId) return;
    setLoadingCollabs(true);
    try {
      // Try RPC that resolves collaborator emails securely
      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "get_document_collaborators",
        { p_doc_id: documentId }
      );

      if (!rpcErr && Array.isArray(rpcData)) {
        setCollaborators(rpcData);
      } else {
        // Fallback to direct table query if RPC isn't created yet
        const { data: tableData } = await supabase
          .from("collaborators")
          .select("id, user_id, role")
          .eq("document_id", documentId);
        setCollaborators(
          (tableData || []).map((c) => ({
            id: c.id,
            user_id: c.user_id,
            email: c.user_id?.slice(0, 8) + "...",
            role: c.role,
          }))
        );
      }

      const { data: docData, error: docErr } = await supabase
        .from("documents")
        .select("*")
        .eq("id", documentId)
        .maybeSingle();

      if (!docErr && docData && typeof docData.is_public === "boolean") {
        setIsPublic(docData.is_public);
        setPublicSupported(true);
      } else if (docData && docData.is_public === undefined) {
        setPublicSupported(false);
      }

      const { data: linksData, error: linksErr } = await supabase
        .from("document_invitations")
        .select("id, token, role, expires_at, revoked_at, created_at")
        .eq("document_id", documentId)
        .is("revoked_at", null)
        .order("created_at", { ascending: false });

      if (!linksErr && Array.isArray(linksData)) {
        setInviteLinks(linksData);
      }
    } finally {
      setLoadingCollabs(false);
    }
  }, [documentId]);

  useEffect(() => {
    if (showModal) {
      fetchCollaboratorsAndSettings();
    }
  }, [showModal, fetchCollaboratorsAndSettings]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(collabUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage({ type: "error", text: "Could not copy link automatically. Copy it manually below." });
    }
  };

  const resolveDocumentTitle = async () => {
    if (documentTitle && documentTitle.trim()) return documentTitle.trim();
    const { data } = await supabase
      .from("documents")
      .select("title")
      .eq("id", documentId)
      .maybeSingle();
    return data?.title || "Untitled Document";
  };

  const resolveInviterEmail = async () => {
    if (inviterEmail) return inviterEmail;
    const { data } = await supabase.auth.getUser();
    return data?.user?.email || "A teammate";
  };

  const sendInviteNotifications = async ({ userId, targetEmail, resolvedTitle, senderEmail }) => {
    let inboxOk = false;
    let emailStatus = { sent: false, configured: false };

    const { error: notifError } = await supabase
      .from("notifications")
      .insert([{
        recipient_id: userId,
        sender_email: senderEmail,
        document_id: documentId,
        document_title: resolvedTitle,
        role,
        link: `/collab/${documentId}`,
      }]);

    if (notifError) {
      console.warn("Could not insert in-app notification:", notifError.message);
    } else {
      inboxOk = true;
    }

    if (!isLocalOnlyApiUrl(API_URL)) {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        const response = await fetch(`${API_URL}/api/send-invite`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            toEmail: targetEmail,
            inviterEmail: senderEmail,
            documentTitle: resolvedTitle,
            role,
            collabUrl,
          }),
        });
        emailStatus = await response.json();
      } catch (emailErr) {
        console.warn("Could not reach invite email endpoint:", emailErr);
      }
    }

    return { inboxOk, emailStatus };
  };

  const handleInvite = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setMessage({ type: "error", text: "Please enter an email address." });
      return;
    }

    setLoading(true);
    setMessage({ type: "", text: "" });

    try {
      const { data, error } = await supabase.rpc("get_user_by_email", {
        p_email: trimmedEmail,
      });

      if (error) throw error;
      if (!data || data.length === 0) {
        setMessage({ type: "error", text: "No user found with that email address." });
        return;
      }

      const userId = data[0].id;

      const { error: insertError } = await supabase
        .from("collaborators")
        .insert([{ document_id: documentId, user_id: userId, role }]);

      const alreadyCollaborator = Boolean(insertError?.message?.includes("duplicate key value"));
      if (insertError && !alreadyCollaborator) throw insertError;

      if (alreadyCollaborator) {
        await supabase
          .from("collaborators")
          .update({ role })
          .eq("document_id", documentId)
          .eq("user_id", userId);
      }

      const [resolvedTitle, senderEmail] = await Promise.all([
        resolveDocumentTitle(),
        resolveInviterEmail(),
      ]);

      const { inboxOk, emailStatus } = await sendInviteNotifications({
        userId,
        targetEmail: trimmedEmail,
        resolvedTitle,
        senderEmail,
      });

      const prefix = alreadyCollaborator
        ? `${trimmedEmail} updated (${role}) — link re-sent`
        : `Invited ${trimmedEmail} as ${role}`;

      if (emailStatus?.sent && inboxOk) {
        setMessage({
          type: "success",
          text: `${prefix}! Notification sent to their email and in-app Inbox.`,
        });
      } else if (emailStatus?.sent) {
        setMessage({
          type: "success",
          text: `${prefix}! Collaboration link emailed to ${trimmedEmail}.`,
        });
      } else if (inboxOk) {
        const emailHint = emailStatus?.configured === false
          ? " (Add SMTP settings in server/.env to also send emails.)"
          : "";
        setMessage({
          type: "success",
          text: `${prefix}! Notification sent to their in-app Inbox.${emailHint}`,
        });
      } else {
        setMessage({
          type: "success",
          text: `${prefix}! Share the link below.`,
        });
      }

      setEmail("");
      fetchCollaboratorsAndSettings();
    } catch (err) {
      setMessage({
        type: "error",
        text: "Error inviting collaborator: " + err.message,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (collabId, nextRole) => {
    const prev = collaborators;
    const target = collaborators.find((c) => c.id === collabId);
    setCollaborators((list) =>
      list.map((c) => (c.id === collabId ? { ...c, role: nextRole } : c))
    );
    const { error } = await supabase
      .from("collaborators")
      .update({ role: nextRole })
      .eq("id", collabId);

    if (error) {
      setCollaborators(prev);
      setMessage({ type: "error", text: "Failed to update role: " + error.message });
    } else if (target?.user_id) {
      const {
        data: { user: actor },
      } = await supabase.auth.getUser();
      await sendUserNotification({
        recipientId: target.user_id,
        senderId: actor?.id,
        senderEmail: inviterEmail || actor?.email,
        documentId,
        documentTitle,
        role: nextRole,
        eventType: "role_changed",
        message: `${inviterEmail || actor?.email || "Owner"} updated your role to ${nextRole} on "${documentTitle || "Untitled Document"}"`,
      });
      await logDocumentActivity({
        documentId,
        actorId: actor?.id,
        actorEmail: inviterEmail || actor?.email,
        actionType: "role_changed",
        summary: `Changed ${target.email || "collaborator"}'s role to ${nextRole}`,
      });
    }
  };

  const handleRemoveCollaborator = async (collabId) => {
    const prev = collaborators;
    setCollaborators((list) => list.filter((c) => c.id !== collabId));
    const { error } = await supabase
      .from("collaborators")
      .delete()
      .eq("id", collabId);

    if (error) {
      setCollaborators(prev);
      setMessage({ type: "error", text: "Failed to remove collaborator: " + error.message });
    }
  };

  const handleTogglePublic = async () => {
    if (!publicSupported) {
      setMessage({
        type: "error",
        text: "Add the is_public column in Supabase SQL Editor to enable public links.",
      });
      return;
    }
    const next = !isPublic;
    setIsPublic(next);
    const { error } = await supabase
      .from("documents")
      .update({ is_public: next })
      .eq("id", documentId);
    if (error) {
      setIsPublic(!next);
      setMessage({ type: "error", text: "Could not update public access: " + error.message });
    } else {
      setMessage({
        type: "success",
        text: next ? "Anyone with the link can now view this document." : "Public link access disabled.",
      });
    }
  };

  const handleGenerateInviteLink = async () => {
    if (!documentId || creatingLink) return;
    setCreatingLink(true);
    setMessage({ type: "", text: "" });
    try {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      if (!currentUser?.id) throw new Error("Sign in required to generate invitation links.");

      const rawToken =
        typeof window !== "undefined" && window.crypto?.randomUUID
          ? window.crypto.randomUUID().replace(/-/g, "")
          : Math.random().toString(36).slice(2) + Date.now().toString(36);

      const { data, error } = await supabase
        .from("document_invitations")
        .insert([
          {
            document_id: documentId,
            token: rawToken,
            role: inviteLinkRole,
            created_by: currentUser.id,
          },
        ])
        .select("id, token, role, expires_at, revoked_at, created_at")
        .single();

      if (error) throw error;
      setInviteLinks((prev) => [data, ...prev]);
      setMessage({ type: "success", text: `Created ${inviteLinkRole} invitation link.` });
    } catch (err) {
      setMessage({
        type: "error",
        text: String(err.message || "").includes("document_invitations")
          ? "Run supabase_migrations.sql to enable revocable invite links."
          : err.message || "Failed to generate invite link.",
      });
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRevokeInviteLink = async (linkId) => {
    const prev = inviteLinks;
    setInviteLinks((cur) => cur.filter((l) => l.id !== linkId));
    const { error } = await supabase
      .from("document_invitations")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", linkId);

    if (error) {
      setInviteLinks(prev);
      setMessage({ type: "error", text: "Failed to revoke invitation link: " + error.message });
    } else {
      setMessage({ type: "success", text: "Invitation link revoked." });
    }
  };

  const handleCopyTokenLink = async (token) => {
    const url = `${window.location.origin}/invite/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2000);
    } catch {
      setMessage({ type: "error", text: `Copy link manually: ${url}` });
    }
  };

  return (
    <>
      <button className="invite-btn" onClick={() => setShowModal(true)}>
        Share
      </button>

      {showModal && (
        <div
          className="invite-modal-overlay"
          onClick={() => setShowModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-modal-title"
        >
          <div className="invite-modal" onClick={(e) => e.stopPropagation()}>
            <div className="invite-modal-header">
              <h3 id="invite-modal-title">Share &amp; Manage Access</h3>
              <button
                type="button"
                className="invite-modal-close"
                onClick={() => setShowModal(false)}
                aria-label="Close share dialog"
              >
                ×
              </button>
            </div>

            {message.text && (
              <div className={`invite-message ${message.type}`}>
                <span>{message.type === "success" ? "✓" : "⚠️"}</span>
                <span>{message.text}</span>
              </div>
            )}

            <form
              className="invite-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleInvite();
              }}
            >
              <div className="invite-form-group">
                <label htmlFor="email">Invite by Email</label>
                <div className="invite-inline-row">
                  <input
                    ref={emailInputRef}
                    id="email"
                    type="email"
                    placeholder="colleague@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    required
                  />
                  <select
                    id="role"
                    aria-label="Role"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    disabled={loading}
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    type="submit"
                    className="invite-btn-submit invite-compact-btn"
                    disabled={loading}
                  >
                    {loading ? <span className="invite-loading"></span> : "Send"}
                  </button>
                </div>
              </div>

              <div className="collab-manage-section">
                <div className="collab-manage-header">
                  <span>People with access</span>
                  <span className="collab-count-pill">{collaborators.length}</span>
                </div>

                {loadingCollabs ? (
                  <p className="collab-empty">Loading collaborators...</p>
                ) : collaborators.length === 0 ? (
                  <p className="collab-empty">No collaborators added yet.</p>
                ) : (
                  <ul className="collab-manage-list">
                    {collaborators.map((c) => (
                      <li key={c.id} className="collab-manage-item">
                        <span className="collab-email" title={c.email}>
                          {c.email}
                        </span>
                        <div className="collab-item-actions">
                          <select
                            value={c.role}
                            onChange={(e) => handleRoleChange(c.id, e.target.value)}
                            aria-label={`Change role for ${c.email}`}
                          >
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          <button
                            type="button"
                            className="collab-remove-btn"
                            onClick={() => handleRemoveCollaborator(c.id)}
                            title="Revoke access"
                          >
                            Remove
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="public-toggle-row">
                <div>
                  <div className="public-toggle-title">Anyone with the link can view</div>
                  <div className="public-toggle-sub">
                    {isPublic ? "Public read-only link is active" : "Restricted to invited collaborators"}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPublic}
                  className={`public-switch ${isPublic ? "on" : ""}`}
                  onClick={handleTogglePublic}
                >
                  <span className="public-switch-thumb" />
                </button>
              </div>

              <div className="invite-link-box">
                <span className="invite-link-label">Direct collaboration link</span>
                <div className="invite-link-row">
                  <input
                    type="text"
                    readOnly
                    value={collabUrl}
                    onClick={(e) => e.target.select()}
                    aria-label="Collaboration link"
                  />
                  <button
                    type="button"
                    className="invite-copy-btn"
                    onClick={handleCopyLink}
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
              </div>

              <div className="collab-manage-section invite-tokens-section">
                <div className="collab-manage-header">
                  <span>Revocable invite links</span>
                  <div className="invite-token-controls">
                    <select
                      aria-label="Invite link role"
                      value={inviteLinkRole}
                      onChange={(e) => setInviteLinkRole(e.target.value)}
                    >
                      <option value="viewer">Viewer</option>
                      <option value="editor">Editor</option>
                    </select>
                    <button
                      type="button"
                      className="invite-copy-btn"
                      onClick={handleGenerateInviteLink}
                      disabled={creatingLink}
                    >
                      {creatingLink ? "Creating..." : "Create Link"}
                    </button>
                  </div>
                </div>

                {inviteLinks.length === 0 ? (
                  <p className="collab-empty">No active invite links yet.</p>
                ) : (
                  <ul className="collab-manage-list">
                    {inviteLinks.map((link) => (
                      <li key={link.id} className="collab-manage-item">
                        <span className="collab-email">
                          /invite/{link.token.slice(0, 10)}… ({link.role})
                        </span>
                        <div className="collab-item-actions">
                          <button
                            type="button"
                            className="invite-copy-btn"
                            onClick={() => handleCopyTokenLink(link.token)}
                          >
                            {copiedToken === link.token ? "Copied!" : "Copy"}
                          </button>
                          <button
                            type="button"
                            className="collab-remove-btn"
                            onClick={() => handleRevokeInviteLink(link.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
