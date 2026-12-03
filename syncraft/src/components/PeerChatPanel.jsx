import React, { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import {
  dispatchMentionNotifications,
  filterMentionCandidates,
  parseActiveMention,
} from "../utils/mentions";
import "./CollaborationPanels.css";

function createChatMessageId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `chat-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function getInitials(name) {
  const cleaned = String(name || "Collaborator").trim();
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function formatChatTime(createdAt) {
  if (!createdAt) return "";
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Determines whether a chat message belongs to the current collaborator tab/user.
 */
export function isOwnChatMessage(msg, senderId = "local-user", senderTabId = null) {
  if (!msg) return false;
  if (senderTabId && msg.senderTabId) {
    return msg.senderTabId === senderTabId;
  }
  return Boolean(msg.senderId && msg.senderId === senderId);
}

export default function PeerChatPanel({
  isOpen,
  onClose,
  ydoc,
  documentId = null,
  documentTitle = "Untitled Document",
  senderName = "Collaborator",
  senderColor = "#0f766e",
  senderId = "local-user",
  senderTabId = null,
  mentionCandidates = [],
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const listRef = useRef(null);
  const listEndRef = useRef(null);
  const inputRef = useRef(null);

  const activeMention = useMemo(() => parseActiveMention(draft), [draft]);
  const mentionMatches = useMemo(() => {
    if (!activeMention || mentionDismissed) return [];
    return filterMentionCandidates(mentionCandidates, activeMention.query, 5);
  }, [mentionCandidates, activeMention, mentionDismissed]);

  useEffect(() => {
    setMentionIndex(0);
  }, [activeMention?.query, mentionMatches.length]);

  const insertChatMention = (candidate) => {
    const label = candidate?.label || candidate?.email;
    if (!label || !activeMention) return;
    setDraft((prev) => {
      const cut = prev.slice(0, prev.length - activeMention.rawLength);
      return `${cut}@${label} `;
    });
    setMentionDismissed(false);
    inputRef.current?.focus();
  };

  useEffect(() => {
    if (!ydoc) {
      setMessages([]);
      return;
    }

    const chatArray = ydoc.getArray("codraft-peer-chat");
    const syncMessages = () => {
      setMessages(chatArray.toArray().filter(Boolean));
    };

    syncMessages();
    chatArray.observe(syncMessages);
    return () => {
      chatArray.unobserve(syncMessages);
    };
  }, [ydoc]);

  useEffect(() => {
    if (!isOpen) return;
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    } else if (listEndRef.current && typeof listEndRef.current.scrollIntoView === "function") {
      listEndRef.current.scrollIntoView({ block: "end" });
    }
  }, [isOpen, messages.length]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    const handleEscape = (e) => {
      if (e.key !== "Escape") return;
      if (mentionMatches.length > 0) {
        e.preventDefault();
        setMentionDismissed(true);
        return;
      }
      e.preventDefault();
      onClose?.();
    };

    window.addEventListener("keydown", handleEscape);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen, mentionMatches.length, onClose]);

  if (!isOpen) return null;

  const handleSend = (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !ydoc) return;

    const chatArray = ydoc.getArray("codraft-peer-chat");
    chatArray.push([
      {
        id: createChatMessageId(),
        senderId,
        ...(senderTabId ? { senderTabId } : {}),
        senderName: senderName || "Collaborator",
        senderColor: senderColor || "#0f766e",
        text: text.slice(0, 500),
        createdAt: new Date().toISOString(),
      },
    ]);
    setDraft("");
    setMentionDismissed(false);

    if (documentId && Array.isArray(mentionCandidates) && mentionCandidates.length > 0) {
      const matched = mentionCandidates.filter((c) => {
        const lbl = String(c?.label || "").trim();
        if (!lbl) return false;
        const pattern = new RegExp(`(?:^|\\s)@${escapeRegExp(lbl)}(?=$|\\s|[.,!?;:])`, "i");
        return pattern.test(text);
      });
      if (matched.length > 0) {
        dispatchMentionNotifications({
          ydoc,
          documentId,
          documentTitle,
          senderId,
          senderName: senderName || "Collaborator",
          candidates: matched,
          excerpt: text,
          sourceLabel: "peer chat",
        }).catch(() => {});
      }
    }
  };

  const handleInputKeyDown = (e) => {
    if (mentionMatches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % mentionMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex((prev) => (prev - 1 + mentionMatches.length) % mentionMatches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const chosen = mentionMatches[mentionIndex] || mentionMatches[0];
        if (chosen) insertChatMention(chosen);
        return;
      }
    }
  };

  return (
    <aside className="editor-side-panel peer-chat-drawer" aria-label="Live Peer Chat">
      <div className="side-panel-header">
        <div className="side-panel-title">
          <MessageCircle size={18} />
          <h3>Peer Chat ({messages.length})</h3>
        </div>
        <button
          type="button"
          className="side-panel-close"
          onClick={onClose}
          aria-label="Close peer chat"
        >
          <X size={18} />
        </button>
      </div>

      <p className="side-panel-readonly-note" style={{ margin: 0 }}>
        Synced live with everyone in this document via CRDT.
      </p>

      <div ref={listRef} className="side-panel-list peer-chat-list">
        {messages.length === 0 ? (
          <p className="side-empty">
            No messages yet. Say hello or coordinate edits live with peers!
          </p>
        ) : (
          messages.map((msg, idx) => {
            const isOwn = isOwnChatMessage(msg, senderId, senderTabId);
            const timeLabel = formatChatTime(msg.createdAt);
            return (
              <div
                key={msg.id || `${msg.createdAt || "msg"}-${idx}`}
                className={`peer-chat-msg ${isOwn ? "own" : ""}`}
              >
                <div
                  className="peer-chat-avatar"
                  style={{ background: msg.senderColor || "#0f766e" }}
                  aria-hidden="true"
                >
                  {getInitials(msg.senderName)}
                </div>
                <div className="peer-chat-bubble">
                  <div className="peer-chat-meta">
                    <span className="peer-chat-author">
                      {msg.senderName || "Collaborator"}
                      {isOwn ? " (You)" : ""}
                    </span>
                    {timeLabel && <span className="peer-chat-time">{timeLabel}</span>}
                  </div>
                  <p className="peer-chat-text">{msg.text}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {mentionMatches.length > 0 && (
        <ul
          className="mention-suggestions peer-chat-mentions"
          role="listbox"
          aria-label="Chat mention suggestions"
        >
          {mentionMatches.map((m, idx) => (
            <li key={m.id || m.label} role="option" aria-selected={idx === mentionIndex}>
              <button
                type="button"
                className={idx === mentionIndex ? "active" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setMentionIndex(idx)}
                onClick={() => insertChatMention(m)}
              >
                @{m.label}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form className="peer-chat-composer" onSubmit={handleSend}>
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setMentionDismissed(false);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder={ydoc ? "Message collaborators… type @ to tag" : "Connecting chat…"}
          aria-label="Chat message"
          maxLength={500}
          disabled={!ydoc}
        />
        <button
          type="submit"
          className="comment-submit-btn peer-chat-send-btn"
          disabled={!ydoc || !draft.trim()}
          aria-label="Send chat message"
        >
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
}
