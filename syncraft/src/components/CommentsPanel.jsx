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
  authorName = "",
  canComment,
  selectedQuote = "",
  ydoc = null,
  provider = null,
}) {
  const [comments, setComments] = useState([]);
  const [collaborators, setCollaborators] = useState([]);
  const [livePeers, setLivePeers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("open");
  const [newBody, setNewBody] = useState("");
  const [replyTargetId, setReplyTargetId] = useState(null);
  const [replyBody, setReplyBody] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const displayAuthor =
    authorName || user?.user_metadata?.full_name || user?.email || "Collaborator";

  const mergeComments = useCallback((baseRows, mapObj) => {
    const byId = new Map();
    (baseRows || []).forEach((item) => {
      if (item?.id) byId.set(item.id, item);
    });
    if (mapObj) {
      mapObj.forEach((item, key) => {
        if (!item) return;
        const id = item.id || key;
        const prev = byId.get(id);
        if (!prev || (item.resolved_at && !prev.resolved_at) || item.updated_at > prev.updated_at) {
          byId.set(id, { ...item, id });
        }
      });
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(a.created_at || "").localeCompare(String(b.created_at || ""))
    );
  }, []);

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

    const dbRows = data || [];
    const commentsMap = ydoc ? ydoc.getMap("codraft-comments") : null;
    if (commentsMap && dbRows.length > 0) {
      dbRows.forEach((row) => {
        if (row?.id && !commentsMap.has(row.id)) {
          commentsMap.set(row.id, row);
        }
      });
    }

    setComments(mergeComments(dbRows, commentsMap));
    setLoading(false);
  }, [documentId, ydoc, mergeComments]);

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
    if (!provider?.awareness) {
      setLivePeers([]);
      return;
    }
    const syncPeers = () => {
      const localClientId = provider.awareness.clientID;
      const peers = [];
      provider.awareness.getStates().forEach((state, clientId) => {
        if (clientId === localClientId) return;
        const name = state?.user?.name;
        if (name && !peers.some((p) => p.email.toLowerCase() === name.toLowerCase())) {
          peers.push({ user_id: `peer-${clientId}`, email: name, role: "editor", isLivePeer: true });
        }
      });
      setLivePeers(peers);
    };
    syncPeers();
    provider.awareness.on("change", syncPeers);
    return () => {
      provider.awareness.off("change", syncPeers);
    };
  }, [provider]);

  useEffect(() => {
    if (!isOpen || !documentId) return;
    loadComments();
    loadMentionCandidates();

    const commentsMap = ydoc ? ydoc.getMap("codraft-comments") : null;
    const handleYjsCommentsChange = () => {
      if (!commentsMap) return;
      setComments((prev) => mergeComments(prev, commentsMap));
    };
    commentsMap?.observe(handleYjsCommentsChange);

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
      commentsMap?.unobserve(handleYjsCommentsChange);
      supabase.removeChannel(channel);
    };
  }, [isOpen, documentId, loadComments, loadMentionCandidates, ydoc, mergeComments]);

  const allMentionCandidates = useMemo(() => {
    const merged = [...collaborators];
    livePeers.forEach((peer) => {
      if (!merged.some((c) => String(c.email || "").toLowerCase() === peer.email.toLowerCase())) {
        merged.push(peer);
      }
    });
    return merged;
  }, [collaborators, livePeers]);

  // Compute active @mention query in composer
  const mentionQuery = useMemo(() => {
    const match = newBody.match(/(?:^|\s)@([a-zA-Z0-9._ -]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [newBody]);

  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    return allMentionCandidates
      .filter((c) => (c.email || "").toLowerCase().includes(mentionQuery))
      .slice(0, 5);
  }, [allMentionCandidates, mentionQuery]);

  const insertMention = (email) => {
    setNewBody((prev) => prev.replace(/(?:^|\s)@([a-zA-Z0-9._ -]*)$/, (m) => {
      const lead = m.startsWith(" ") ? " " : "";
      return `${lead}@${email} `;
    }));
  };

  const replyMentionQuery = useMemo(() => {
    const match = replyBody.match(/(?:^|\s)@([a-zA-Z0-9._ -]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [replyBody]);

  const replyMentionMatches = useMemo(() => {
    if (replyMentionQuery === null) return [];
    return allMentionCandidates
      .filter((c) => (c.email || "").toLowerCase().includes(replyMentionQuery))
      .slice(0, 5);
  }, [allMentionCandidates, replyMentionQuery]);

  const insertReplyMention = (email) => {
    setReplyBody((prev) => prev.replace(/(?:^|\s)@([a-zA-Z0-9._ -]*)$/, (m) => {
      const lead = m.startsWith(" ") ? " " : "";
      return `${lead}@${email} `;
    }));
  };

  const pushYjsNotification = useCallback(
    (payload) => {
      if (!ydoc) return;
      try {
        const id =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `notif-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
        ydoc.getMap("codraft-notifications").set(id, {
          id,
          document_id: documentId,
          document_title: documentTitle || "Untitled Document",
          sender_id: user?.id || "local-user",
          sender_email: displayAuthor,
          link: `/collab/${documentId}`,
          is_read: false,
          created_at: new Date().toISOString(),
          ...payload,
        });
      } catch {
        // ignore Yjs notification sync errors
      }
    },
    [ydoc, documentId, documentTitle, user?.id, displayAuthor]
  );

  const notifyMentionedUsers = async (bodyText, eventType, parentComment) => {
    const mentions = extractMentions(bodyText);
    const notifiedKeys = new Set();
    const lowerBody = String(bodyText || "").toLowerCase();

    for (const candidate of allMentionCandidates) {
      const label = String(candidate.email || "").trim();
      const lowerLabel = label.toLowerCase();
      if (!lowerLabel) continue;

      const matchedToken = mentions.some(
        (token) => lowerLabel === token || lowerLabel.startsWith(token + "@")
      );
      const matchedFullName = lowerBody.includes(`@${lowerLabel}`);

      if ((matchedToken || matchedFullName) && !notifiedKeys.has(lowerLabel)) {
        notifiedKeys.add(lowerLabel);
        if (candidate.user_id && candidate.user_id !== user?.id && !String(candidate.user_id).startsWith("peer-")) {
          await sendUserNotification({
            recipientId: candidate.user_id,
            senderId: user?.id,
            senderEmail: displayAuthor,
            documentId,
            documentTitle,
            role: candidate.role || "collaborator",
            eventType: "mention",
            message: `${displayAuthor} mentioned you in "${documentTitle || "Untitled Document"}": ${bodyText.slice(0, 90)}`,
          });
        }
        if (lowerLabel !== displayAuthor.toLowerCase()) {
          pushYjsNotification({
            target_name: label,
            role: candidate.role || "collaborator",
            event_type: "mention",
            message: `${displayAuthor} mentioned you in "${documentTitle || "Untitled Document"}": ${bodyText.slice(0, 90)}`,
          });
        }
      }
    }

    let sentBroadcast = false;
    if (parentComment?.author_id && !notifiedKeys.has(String(parentComment.author_email || "").toLowerCase())) {
      if (parentComment.author_id !== user?.id) {
        await sendUserNotification({
          recipientId: parentComment.author_id,
          senderId: user?.id,
          senderEmail: displayAuthor,
          documentId,
          documentTitle,
          role: "collaborator",
          eventType: eventType || "reply",
          message: `${displayAuthor} replied to your comment in "${documentTitle || "Untitled Document"}"`,
        });
      }
      if (
        parentComment.author_email &&
        parentComment.author_email.toLowerCase() !== displayAuthor.toLowerCase()
      ) {
        pushYjsNotification({
          target_name: parentComment.author_email,
          role: "collaborator",
          event_type: eventType || "reply",
          message: `${displayAuthor} replied to your comment in "${documentTitle || "Untitled Document"}"`,
        });
      }
    }

    // Always notify all other collaborators on the document when a comment or reply is posted
    if (!sentBroadcast) {
      pushYjsNotification({
        target_name: "*",
        exclude_targets: Array.from(notifiedKeys),
        role: "collaborator",
        event_type: eventType || "comment",
        message:
          eventType === "reply"
            ? `${displayAuthor} replied in "${documentTitle || "Untitled Document"}": ${bodyText.slice(0, 90)}`
            : `${displayAuthor} commented on "${documentTitle || "Untitled Document"}": ${bodyText.slice(0, 90)}`,
      });
      sentBroadcast = true;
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
          author_email: displayAuthor,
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

    if (ydoc && data?.id) {
      ydoc.getMap("codraft-comments").set(data.id, data);
    }
    setComments((prev) => (prev.some((c) => c.id === data.id) ? prev : [...prev, data]));
    setNewBody("");
    setSubmitting(false);

    await notifyMentionedUsers(trimmed, "comment", null);
    await logDocumentActivity({
      documentId,
      actorId: user.id,
      actorEmail: displayAuthor,
      actionType: "comment_added",
      summary: `${displayAuthor} commented: "${trimmed.slice(0, 60)}"`,
      ydoc,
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
          author_email: displayAuthor,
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

    if (ydoc && data?.id) {
      ydoc.getMap("codraft-comments").set(data.id, data);
    }
    setComments((prev) => (prev.some((c) => c.id === data.id) ? prev : [...prev, data]));
    setReplyBody("");
    setReplyTargetId(null);
    setSubmitting(false);

    await notifyMentionedUsers(trimmed, "reply", parentComment);
    await logDocumentActivity({
      documentId,
      actorId: user.id,
      actorEmail: displayAuthor,
      actionType: "comment_replied",
      summary: `${displayAuthor} replied to a thread`,
      ydoc,
    });
  };

  const handleToggleResolve = async (comment) => {
    if (!canComment || !user?.id) return;
    const resolving = !comment.resolved_at;
    const nextResolvedAt = resolving ? new Date().toISOString() : null;
    const nextResolvedBy = resolving ? user.id : null;
    const updatedComment = {
      ...comment,
      resolved_at: nextResolvedAt,
      resolved_by: nextResolvedBy,
      updated_at: new Date().toISOString(),
    };

    setComments((prev) =>
      prev.map((c) => (c.id === comment.id ? updatedComment : c))
    );
    if (ydoc && comment.id) {
      ydoc.getMap("codraft-comments").set(comment.id, updatedComment);
    }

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
      actorEmail: displayAuthor,
      actionType: resolving ? "comment_resolved" : "comment_reopened",
      summary: `${displayAuthor} ${resolving ? "resolved" : "reopened"} a comment thread`,
      ydoc,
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

      {canComment ? (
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
      ) : (
        <div className="side-panel-readonly-note">
          View-only access — commenting is disabled for viewers.
        </div>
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
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleReplySubmit(thread);
                        }
                      }}
                      placeholder="Write a reply... type @ to tag"
                      aria-label={`Reply to ${thread.author_email}`}
                    />
                    {replyMentionMatches.length > 0 && (
                      <ul className="mention-suggestions" role="listbox" aria-label="Reply mention suggestions">
                        {replyMentionMatches.map((m) => (
                          <li key={m.user_id || m.email}>
                            <button type="button" onClick={() => insertReplyMention(m.email)}>
                              @{m.email}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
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
