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

export default function PeerChatPanel({
  isOpen,
  onClose,
  ydoc,
  documentId = null,
  documentTitle = "Untitled Document",
  senderName = "Collaborator",
  senderColor = "#0f766e",
  senderId = "local-user",
  mentionCandidates = [],
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const listEndRef = useRef(null);

  const activeMention = useMemo(() => parseActiveMention(draft), [draft]);
  const mentionMatches = useMemo(() => {
    if (!activeMention) return [];
    return filterMentionCandidates(mentionCandidates, activeMention.query, 5);
  }, [mentionCandidates, activeMention]);

  const insertChatMention = (candidate) => {
    const label = candidate?.label || candidate?.email;
    if (!label || !activeMention) return;
    setDraft((prev) => {
      const cut = prev.slice(0, prev.length - activeMention.rawLength);
      return `${cut}@${label} `;
    });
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
    if (isOpen && listEndRef.current && typeof listEndRef.current.scrollIntoView === "function") {
      listEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [isOpen, messages.length]);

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
        senderName: senderName || "Collaborator",
        senderColor: senderColor || "#0f766e",
        text: text.slice(0, 500),
        createdAt: new Date().toISOString(),
      },
    ]);
    setDraft("");

    if (documentId && Array.isArray(mentionCandidates) && mentionCandidates.length > 0) {
      const lowerText = text.toLowerCase();
      const matched = mentionCandidates.filter((c) => {
        const lbl = String(c?.label || "").trim().toLowerCase();
        return lbl && lowerText.includes(`@${lbl}`);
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

      <div className="side-panel-list peer-chat-list">
        {messages.length === 0 ? (
          <p className="side-empty">
            No messages yet. Say hello or coordinate edits live with peers!
          </p>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.senderId === senderId;
            const timeLabel = msg.createdAt
              ? new Date(msg.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "";
            return (
              <div
                key={msg.id}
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
          {mentionMatches.map((m) => (
            <li key={m.id || m.label}>
              <button type="button" onClick={() => insertChatMention(m)}>
                @{m.label}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form className="peer-chat-composer" onSubmit={handleSend}>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message collaborators… type @ to tag"
          aria-label="Chat message"
          maxLength={500}
        />
        <button
          type="submit"
          className="comment-submit-btn"
          disabled={!draft.trim()}
          aria-label="Send chat message"
        >
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
}
