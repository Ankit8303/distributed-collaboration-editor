import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "./supabase_client";
import { ArrowLeft, Bell, Check, CheckCheck } from "lucide-react";
import "./Documents.css";

export default function NotificationsPage({ user }) {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError("");
    const { data, error: queryErr } = await supabase
      .from("notifications")
      .select("*")
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (queryErr) {
      setError(queryErr.message || "Failed to load notifications.");
      setLoading(false);
      return;
    }

    setNotifications(data || []);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (notifId) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n))
    );
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", notifId)
      .eq("recipient_id", user.id);
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("recipient_id", user.id)
      .eq("is_read", false);
  };

  const handleOpenNotification = async (notif) => {
    if (!notif.is_read) {
      await handleMarkRead(notif.id);
    }
    if (notif.document_id) {
      navigate(`/collab/${notif.document_id}`);
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const visible =
    filter === "unread"
      ? notifications.filter((n) => !n.is_read)
      : notifications;

  return (
    <div className="dashboard-wrapper">
      <nav className="dashboard-navbar" aria-label="Notification center navigation">
        <div className="navbar-content">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate(`/my-documents/${user?.id}`)}
          >
            <ArrowLeft size={16} />
            Back to Workspace
          </button>

          <div className="navbar-actions">
            {unreadCount > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleMarkAllRead}
              >
                <CheckCheck size={16} />
                Mark all read ({unreadCount})
              </button>
            )}
          </div>
        </div>
      </nav>

      <main className="dashboard-container">
        <header className="welcome-section">
          <h1 className="welcome-title">Notification Center</h1>
          <p className="welcome-subtitle">
            Stay up to date with invites, comments, @mentions, and role changes.
          </p>

          <div className="filter-tabs" role="tablist" aria-label="Notification filter" style={{ marginTop: "1rem" }}>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "all"}
              className={`filter-tab ${filter === "all" ? "active" : ""}`}
              onClick={() => setFilter("all")}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "unread"}
              className={`filter-tab ${filter === "unread" ? "active" : ""}`}
              onClick={() => setFilter("unread")}
            >
              Unread ({unreadCount})
            </button>
          </div>
        </header>

        {error && (
          <div className="dashboard-inline-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="empty-state" role="status">
            <p className="empty-state-subtitle">Loading notifications...</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="empty-state" role="status">
            <Bell size={42} />
            <h2 className="empty-state-title">
              {filter === "unread" ? "No unread notifications" : "All caught up"}
            </h2>
            <p className="empty-state-subtitle">
              Real-time collaboration alerts will appear here automatically.
            </p>
          </div>
        ) : (
          <ul className="trash-list">
            {visible.map((notif) => (
              <li
                key={notif.id}
                className={`trash-row ${notif.is_read ? "" : "notif-row-unread"}`}
              >
                <div className="trash-row-info">
                  <Bell size={18} />
                  <div>
                    <p style={{ margin: 0, fontWeight: notif.is_read ? 400 : 600 }}>
                      {notif.message ||
                        `${notif.sender_email || "A teammate"} invited you to "${
                          notif.document_title || "Untitled Document"
                        }" as ${notif.role || "collaborator"}`}
                    </p>
                    <span className="document-meta">
                      {notif.event_type || "invite"} ·{" "}
                      {notif.created_at
                        ? new Date(notif.created_at).toLocaleString()
                        : "Just now"}
                    </span>
                  </div>
                </div>
                <div className="trash-row-actions">
                  {!notif.is_read && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handleMarkRead(notif.id)}
                    >
                      <Check size={14} />
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleOpenNotification(notif)}
                  >
                    Open Document
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
