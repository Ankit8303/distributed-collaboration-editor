import React, { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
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
  senderName = "Collaborator",
  senderColor = "#0f766e",
  senderId = "local-user",
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const listEndRef = useRef(null);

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
  };

  return (
    <aside className="collab-drawer peer-chat-drawer" aria-label="Live Peer Chat">
      <div className="collab-drawer-header">
        <div className="collab-drawer-title">
          <MessageCircle size={18} />
          <h3>Peer Chat ({messages.length})</h3>
        </div>
        <button
          type="button"
          className="collab-close-btn"
          onClick={onClose}
          aria-label="Close peer chat"
        >
          <X size={18} />
        </button>
      </div>

      <p className="collab-context-banner">
        Synced live with everyone in this document via CRDT.
      </p>

      <div className="collab-drawer-body peer-chat-list">
        {messages.length === 0 ? (
          <p className="collab-empty">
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

      <form className="peer-chat-composer" onSubmit={handleSend}>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message collaborators…"
          aria-label="Chat message"
          maxLength={500}
        />
        <button
          type="submit"
          className="collab-primary-btn"
          disabled={!draft.trim()}
          aria-label="Send chat message"
        >
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
}
