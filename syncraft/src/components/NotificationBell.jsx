import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { supabase } from "./supabase_client";
import "./NotificationBell.css";

function formatRelativeTime(dateString) {
  if (!dateString) return "";
  const diffMs = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default function NotificationBell({ user, variant = "toolbar", localAuthorName = "" }) {
  const [notifications, setNotifications] = useState([]);
  const [open, setOpen] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [toastNotif, setToastNotif] = useState(null);
  const wrapperRef = useRef(null);
  const navigate = useNavigate();

  const isOwnNotification = useCallback(
    (notif) => {
      if (!localAuthorName || !notif?.sender_email) return false;
      return (
        String(notif.sender_email).trim().toLowerCase() ===
        String(localAuthorName).trim().toLowerCase()
      );
    },
    [localAuthorName]
  );

  const fetchNotifications = useCallback(async () => {
    if (!user?.id) return;
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      if (error.message?.includes("notifications") || error.code === "PGRST205") {
        setTableMissing(true);
      }
      return;
    }

    setTableMissing(false);
    if (data) setNotifications(data.filter((n) => !isOwnNotification(n)));
  }, [user?.id, isOwnNotification]);

  useEffect(() => {
    fetchNotifications();
    const intervalId = setInterval(fetchNotifications, 10000);
    return () => clearInterval(intervalId);
  }, [fetchNotifications]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`notif-bell-${user.id}-${variant}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${user.id}`,
        },
        (payload) => {
          if (payload?.new && !isOwnNotification(payload.new)) {
            setNotifications((prev) =>
              prev.some((n) => n.id === payload.new.id) ? prev : [payload.new, ...prev]
            );
            setToastNotif(payload.new);
            setTimeout(() => {
              setToastNotif((current) =>
                current?.id === payload.new.id ? null : current
              );
            }, 8000);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, variant, isOwnNotification]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    if (open) {
      window.document.addEventListener("mousedown", handleOutside);
      window.document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      window.document.removeEventListener("mousedown", handleOutside);
      window.document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  if (!user?.id) return null;

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) fetchNotifications();
  };

  const handleOpenNotification = async (notif) => {
    if (!notif.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      );
      await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", notif.id);
    }
    setOpen(false);
    const targetLink = notif.link || `/collab/${notif.document_id}`;
    if (
      notif.event_type === "comment" ||
      notif.event_type === "mention" ||
      notif.event_type === "reply"
    ) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("codraft-open-comments", {
            detail: { documentId: notif.document_id },
          })
        );
      }
      const sep = targetLink.includes("?") ? "&" : "?";
      navigate(`${targetLink}${sep}comments=open`);
    } else {
      navigate(targetLink);
    }
  };

  const handleMarkAllRead = async () => {
    if (!user?.id || unreadCount === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("recipient_id", user.id)
      .eq("is_read", false);
  };

  return (
    <div className="notif-wrapper" ref={wrapperRef}>
      <button
        type="button"
        className={`notif-trigger ${variant === "navbar" ? "notif-trigger-navbar" : "notif-trigger-toolbar"}`}
        onClick={handleToggle}
        title="Notifications"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Bell size={variant === "navbar" ? 19 : 18} />
        {variant === "navbar" && <span className="notif-trigger-label">Notifications</span>}
        {unreadCount > 0 && (
          <span className="notif-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="notif-dropdown">
          <div className="notif-dropdown-header">
            <h4>Notifications</h4>
            {unreadCount > 0 && (
              <button type="button" className="notif-mark-read" onClick={handleMarkAllRead}>
                Mark all read
              </button>
            )}
          </div>

          {tableMissing ? (
            <div className="notif-empty">
              Notifications table not found in Supabase yet. Run the <code>notifications</code> SQL in Supabase SQL Editor.
            </div>
          ) : notifications.length === 0 ? (
            <div className="notif-empty">
              No collaboration invites yet.
            </div>
          ) : (
            <ul className="notif-list" role="menu">
              {notifications.map((notif) => {
                const isViewerRole = notif.role === "viewer";
                return (
                  <li
                    key={notif.id}
                    className={`notif-item ${notif.is_read ? "read" : "unread"}`}
                    role="none"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="notif-item-btn"
                      onClick={() => handleOpenNotification(notif)}
                    >
                      <div className="notif-item-text">
                        {notif.message ? (
                          <span>{notif.message}</span>
                        ) : (
                          <>
                            <strong>{notif.sender_email || "A teammate"}</strong> invited you to{" "}
                            <strong>&quot;{notif.document_title || "Untitled Document"}&quot;</strong> as{" "}
                            <span className={`notif-role ${isViewerRole ? "viewer" : "editor"}`}>
                              {isViewerRole ? "Viewer (View only)" : "Editor (Can edit)"}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="notif-item-footer">
                        <span className="notif-time">{formatRelativeTime(notif.created_at)}</span>
                        <span className="notif-action-pill">Start Collaborating →</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div style={{ padding: "0.5rem 0.75rem", borderTop: "1px solid var(--border-default, #e2e8f0)", textAlign: "center" }}>
            <button
              type="button"
              className="notif-mark-read"
              onClick={() => {
                setOpen(false);
                navigate("/notifications");
              }}
            >
              View all in Notification Center →
            </button>
          </div>
        </div>
      )}

      {toastNotif && (
        <div className="notif-toast" role="status">
          <div className="notif-toast-body">
            <strong>
              {toastNotif.event_type && toastNotif.event_type !== "invite"
                ? "New workspace update"
                : "New collaboration invite"}
            </strong>
            <span>
              {toastNotif.message ||
                `${toastNotif.sender_email || "A teammate"} invited you to "${toastNotif.document_title || "Untitled Document"}"`}
            </span>
          </div>
          <button
            type="button"
            className="notif-toast-open"
            onClick={() => {
              const target = toastNotif;
              setToastNotif(null);
              handleOpenNotification(target);
            }}
          >
            Open
          </button>
          <button
            type="button"
            className="notif-toast-close"
            onClick={() => setToastNotif(null)}
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
