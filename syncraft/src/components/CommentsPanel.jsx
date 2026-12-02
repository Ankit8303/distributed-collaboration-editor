import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase_client";
import {
  extractMentions,
  logDocumentActivity,
  sendUserNotification,
} from "../utils/activity";
import { MessageSquare, CheckCircle2, RotateCcw, Send, X } from "lucide-react";
import "./CollaborationPanels.css";

export default function CommentsPanel({
  isOpen,
  onClose,
  documentId,
  documentTitle,
  user,
  canComment,
  selectedQuote = "",
}) {
  const [comments, setComments] = useState([]);
  const [collaborators, setCollaborators] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("open");
  const [newBody, setNewBody] = useState("");
  const [replyTargetId, setReplyTargetId] = useState(null);
  const [replyBody, setReplyBody] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadComments = useCallback(async () => {
    if (!documentId) return;
    setLoading(true);
    setError("");
    const { data, error: queryErr } = await supabase
      .from("document_comments")
      .select("*")
      .eq("document_id", documentId)
      .order("created_at", { ascending: true });

    if (queryErr) {
      if (String(queryErr.message || "").includes("document_comments")) {
        setError("Run supabase_migrations.sql in Supabase SQL Editor to enable document comments.");
      } else {
        setError(queryErr.message || "Failed to load comments.");
      }
      setLoading(false);
      return;
    }

    setComments(data || []);
    setLoading(false);
  }, [documentId]);

  const loadMentionCandidates = useCallback(async () => {
    if (!documentId) return;
    const { data, error: rpcErr } = await supabase.rpc("get_document_collaborators", {
      p_doc_id: documentId,
    });
    if (!rpcErr && Array.isArray(data)) {
      setCollaborators(data);
    }
  }, [documentId]);

  useEffect(() => {
    if (!isOpen || !documentId) return;
    loadComments();
    loadMentionCandidates();

    const channel = supabase
      .channel(`doc-comments-${documentId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "document_comments",
          filter: `document_id=eq.${documentId}`,
        },
        () => {
          loadComments();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isOpen, documentId, loadComments, loadMentionCandidates]);

  // Compute active @mention query in composer
  const mentionQuery = useMemo(() => {
    const match = newBody.match(/(?:^|\s)@([a-zA-Z0-9._-]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [newBody]);

  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    return collaborators
      .filter((c) => (c.email || "").toLowerCase().includes(mentionQuery))
      .slice(0, 5);
  }, [collaborators, mentionQuery]);

  const insertMention = (email) => {
    setNewBody((prev) => prev.replace(/(?:^|\s)@([a-zA-Z0-9._-]*)$/, (m) => {
      const lead = m.startsWith(" ") ? " " : "";
      return `${lead}@${email} `;
    }));
  };

  const notifyMentionedUsers = async (bodyText, eventType, parentComment) => {
    const mentions = extractMentions(bodyText);
    const notifiedIds = new Set();

    for (const token of mentions) {
      const target = collaborators.find(
        (c) =>
          c.email?.toLowerCase() === token ||
          c.email?.toLowerCase().startsWith(token + "@")
      );
      if (target?.user_id && target.user_id !== user?.id) {
        notifiedIds.add(target.user_id);
        await sendUserNotification({
          recipientId: target.user_id,
          senderId: user?.id,
          senderEmail: user?.email,
          documentId,
          documentTitle,
          role: target.role || "collaborator",
          eventType: "mention",
          message: `${user?.email} mentioned you in "${documentTitle || "Untitled Document"}": ${bodyText.slice(0, 90)}`,
        });
      }
    }

    if (parentComment?.author_id && !notifiedIds.has(parentComment.author_id)) {
      await sendUserNotification({
        recipientId: parentComment.author_id,
        senderId: user?.id,
        senderEmail: user?.email,
        documentId,
        documentTitle,
        role: "collaborator",
        eventType: eventType || "reply",
        message: `${user?.email} replied to your comment in "${documentTitle || "Untitled Document"}"`,
      });
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    const trimmed = newBody.trim();
    if (!trimmed || !canComment || !user?.id || submitting) return;

    setSubmitting(true);
    setError("");
    const mentions = extractMentions(trimmed);

    const { data, error: insertErr } = await supabase
      .from("document_comments")
      .insert([
        {
          document_id: documentId,
          parent_id: null,
          author_id: user.id,
          author_email: user.email || "Collaborator",
          quote: selectedQuote ? selectedQuote.slice(0, 180) : "",
          body: trimmed,
          mentions,
        },
      ])
      .select()
      .single();

    if (insertErr) {
      setError(insertErr.message || "Could not post comment.");
      setSubmitting(false);
      return;
    }

    setComments((prev) => [...prev, data]);
    setNewBody("");
    setSubmitting(false);

    await notifyMentionedUsers(trimmed, "comment", null);
    await logDocumentActivity({
      documentId,
      actorId: user.id,
      actorEmail: user.email,
      actionType: "comment_added",
      summary: `${user.email || "Collaborator"} commented: "${trimmed.slice(0, 60)}"`,
    });
  };

  const handleReplySubmit = async (parentComment) => {
    const trimmed = replyBody.trim();
    if (!trimmed || !canComment || !user?.id || submitting) return;

    setSubmitting(true);
    setError("");
    const { data, error: replyErr } = await supabase
      .from("document_comments")
      .insert([
        {
          document_id: documentId,
          parent_id: parentComment.id,
          author_id: user.id,
          author_email: user.email || "Collaborator",
          body: trimmed,
          mentions: extractMentions(trimmed),
        },
      ])
      .select()
      .single();

    if (replyErr) {
      setError(replyErr.message || "Could not post reply.");
      setSubmitting(false);
      return;
    }

    setComments((prev) => [...prev, data]);
    setReplyBody("");
    setReplyTargetId(null);
    setSubmitting(false);

    await notifyMentionedUsers(trimmed, "reply", parentComment);
    await logDocumentActivity({
      documentId,
      actorId: user.id,
      actorEmail: user.email,
      actionType: "comment_replied",
      summary: `${user.email || "Collaborator"} replied to a thread`,
    });
  };

  const handleToggleResolve = async (comment) => {
    if (!canComment || !user?.id) return;
    const resolving = !comment.resolved_at;
    const nextResolvedAt = resolving ? new Date().toISOString() : null;
    const nextResolvedBy = resolving ? user.id : null;

    setComments((prev) =>
      prev.map((c) =>
        c.id === comment.id
          ? { ...c, resolved_at: nextResolvedAt, resolved_by: nextResolvedBy }
          : c
      )
    );

    const { error: updErr } = await supabase
      .from("document_comments")
      .update({ resolved_at: nextResolvedAt, resolved_by: nextResolvedBy })
      .eq("id", comment.id);

    if (updErr) {
      loadComments();
      setError(updErr.message || "Failed to update comment status.");
      return;
    }

    await logDocumentActivity({
      documentId,
      actorId: user.id,
      actorEmail: user.email,
      actionType: resolving ? "comment_resolved" : "comment_reopened",
      summary: `${user.email || "Collaborator"} ${resolving ? "resolved" : "reopened"} a comment thread`,
    });
  };

  if (!isOpen) return null;

  const topLevel = comments.filter((c) => !c.parent_id);
  const repliesByParent = comments.reduce((acc, item) => {
    if (item.parent_id) {
      acc[item.parent_id] = acc[item.parent_id] || [];
      acc[item.parent_id].push(item);
    }
    return acc;
  }, {});

  const visibleThreads = topLevel.filter((c) => {
    if (filter === "open") return !c.resolved_at;
    if (filter === "resolved") return Boolean(c.resolved_at);
    return true;
  });

  return (
    <aside className="editor-side-panel" aria-label="Document Comments">
      <div className="side-panel-header">
        <div className="side-panel-title">
          <MessageSquare size={18} />
          <h3>Comments</h3>
        </div>
        <button
          type="button"
          className="side-panel-close"
          onClick={onClose}
          aria-label="Close comments panel"
        >
          <X size={18} />
        </button>
      </div>

      <div className="side-panel-tabs" role="tablist" aria-label="Comment filter">
        {["open", "resolved", "all"].map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={filter === tab}
            className={`side-filter-btn ${filter === tab ? "active" : ""}`}
            onClick={() => setFilter(tab)}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {error && (
        <div className="side-panel-error" role="alert">
          {error}
        </div>
      )}

      {canComment && (
        <form className="comment-composer" onSubmit={handleAddComment}>
          {selectedQuote && (
            <div className="comment-quote-preview">&ldquo;{selectedQuote}&rdquo;</div>
          )}
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder="Add a comment… type @ to mention a collaborator"
            rows={3}
            aria-label="New comment"
            disabled={submitting}
          />
          {mentionMatches.length > 0 && (
            <ul className="mention-suggestions" role="listbox" aria-label="Mention suggestions">
              {mentionMatches.map((m) => (
                <li key={m.user_id || m.email}>
                  <button type="button" onClick={() => insertMention(m.email)}>
                    @{m.email}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="submit"
            className="comment-submit-btn"
            disabled={submitting || !newBody.trim()}
          >
            <Send size={14} />
            {submitting ? "Posting..." : "Post Comment"}
          </button>
        </form>
      )}

      <div className="side-panel-list">
        {loading ? (
          <p className="side-empty">Loading comments...</p>
        ) : visibleThreads.length === 0 ? (
          <p className="side-empty">No {filter === "all" ? "" : filter} comments yet.</p>
        ) : (
          visibleThreads.map((thread) => {
            const replies = repliesByParent[thread.id] || [];
            return (
              <div
                key={thread.id}
                className={`comment-card ${thread.resolved_at ? "resolved" : ""}`}
              >
                <div className="comment-card-header">
                  <strong>{thread.author_email}</strong>
                  <span className="comment-time">
                    {thread.created_at
                      ? new Date(thread.created_at).toLocaleString()
                      : "Just now"}
                  </span>
                </div>

                {thread.quote && (
                  <blockquote className="comment-quote">{thread.quote}</blockquote>
                )}

                <p className="comment-body">{thread.body}</p>

                <div className="comment-actions">
                  {canComment && (
                    <>
                      <button
                        type="button"
                        className="comment-action-link"
                        onClick={() =>
                          setReplyTargetId(
                            replyTargetId === thread.id ? null : thread.id
                          )
                        }
                      >
                        Reply
                      </button>
                      <button
                        type="button"
                        className="comment-action-link"
                        onClick={() => handleToggleResolve(thread)}
                      >
                        {thread.resolved_at ? (
                          <>
                            <RotateCcw size={13} /> Reopen
                          </>
                        ) : (
                          <>
                            <CheckCircle2 size={13} /> Resolve
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>

                {replies.length > 0 && (
                  <div className="comment-replies">
                    {replies.map((rep) => (
                      <div key={rep.id} className="comment-reply-item">
                        <div className="comment-card-header">
                          <strong>{rep.author_email}</strong>
                          <span className="comment-time">
                            {rep.created_at
                              ? new Date(rep.created_at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : ""}
                          </span>
                        </div>
                        <p className="comment-body">{rep.body}</p>
                      </div>
                    ))}
                  </div>
                )}

                {replyTargetId === thread.id && canComment && (
                  <div className="reply-box">
                    <input
                      type="text"
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Write a reply..."
                      aria-label={`Reply to ${thread.author_email}`}
                    />
                    <button
                      type="button"
                      className="comment-submit-btn"
                      onClick={() => handleReplySubmit(thread)}
                      disabled={submitting || !replyBody.trim()}
                    >
                      Send Reply
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
