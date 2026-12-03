import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase_client";
import { Activity, X } from "lucide-react";
import "./CollaborationPanels.css";

export default function ActivityFeedPanel({ isOpen, onClose, documentId, ydoc = null }) {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const mergeActivities = useCallback((baseRows, mapObj) => {
    const byId = new Map();
    (baseRows || []).forEach((item) => {
      if (item?.id) byId.set(item.id, item);
    });
    if (mapObj) {
      mapObj.forEach((item, key) => {
        if (!item) return;
        const id = item.id || key;
        if (!byId.has(id)) {
          byId.set(id, { ...item, id });
        }
      });
    }
    return Array.from(byId.values())
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
      .slice(0, 40);
  }, []);

  const loadActivities = useCallback(async () => {
    if (!documentId) return;
    setLoading(true);
    setError("");
    const { data, error: queryErr } = await supabase
      .from("document_activities")
      .select("*")
      .eq("document_id", documentId)
      .order("created_at", { ascending: false })
      .limit(40);

    if (queryErr) {
      if (String(queryErr.message || "").includes("document_activities")) {
        setError("Run supabase_migrations.sql in Supabase SQL Editor to enable activity logs.");
      } else {
        setError(queryErr.message || "Failed to load activity.");
      }
      setLoading(false);
      return;
    }

    const dbRows = data || [];
    const actMap = ydoc ? ydoc.getMap("codraft-activities") : null;
    if (actMap && dbRows.length > 0) {
      dbRows.forEach((row) => {
        if (row?.id && !actMap.has(row.id)) {
          actMap.set(row.id, row);
        }
      });
    }

    setActivities(mergeActivities(dbRows, actMap));
    setLoading(false);
  }, [documentId, ydoc, mergeActivities]);

  useEffect(() => {
    if (!isOpen || !documentId) return;
    loadActivities();

    const actMap = ydoc ? ydoc.getMap("codraft-activities") : null;
    const handleYjsActivity = () => {
      if (!actMap) return;
      setActivities((prev) => mergeActivities(prev, actMap));
    };
    actMap?.observe(handleYjsActivity);

    const channel = supabase
      .channel(`doc-activity-${documentId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "document_activities",
          filter: `document_id=eq.${documentId}`,
        },
        (payload) => {
          if (payload?.new) {
            setActivities((prev) =>
              prev.some((a) => a.id === payload.new.id)
                ? prev
                : [payload.new, ...prev.slice(0, 39)]
            );
          }
        }
      )
      .subscribe();

    return () => {
      actMap?.unobserve(handleYjsActivity);
      supabase.removeChannel(channel);
    };
  }, [isOpen, documentId, loadActivities, ydoc, mergeActivities]);

  if (!isOpen) return null;

  return (
    <aside className="editor-side-panel" aria-label="Document Activity Feed">
      <div className="side-panel-header">
        <div className="side-panel-title">
          <Activity size={18} />
          <h3>Activity Feed</h3>
        </div>
        <button
          type="button"
          className="side-panel-close"
          onClick={onClose}
          aria-label="Close activity feed"
        >
          <X size={18} />
        </button>
      </div>

      {error && (
        <div className="side-panel-error" role="alert">
          {error}
        </div>
      )}

      <div className="side-panel-list">
        {loading ? (
          <p className="side-empty">Loading activity...</p>
        ) : activities.length === 0 ? (
          <p className="side-empty">No recorded activity yet for this document.</p>
        ) : (
          <ul className="activity-timeline">
            {activities.map((item) => (
              <li key={item.id} className="activity-item">
                <div className="activity-dot" aria-hidden="true" />
                <div className="activity-content">
                  <p className="activity-summary">{item.summary}</p>
                  <span className="activity-meta">
                    {item.action_type} ·{" "}
                    {item.created_at
                      ? new Date(item.created_at).toLocaleString()
                      : "Just now"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
