import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "./supabase_client";
import {
  ArrowLeft,
  RotateCcw,
  Trash2,
  AlertTriangle,
  FileText,
} from "lucide-react";
import "./Documents.css";

export default function TrashPage({ user }) {
  const navigate = useNavigate();
  const [trashedDocs, setTrashedDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmPurgeAll, setConfirmPurgeAll] = useState(false);

  const loadTrash = async () => {
    if (!user?.id) return;
    setLoading(true);
    setError("");
    try {
      const { data, error: queryErr } = await supabase
        .from("documents")
        .select("*")
        .eq("owner_id", user.id)
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false });

      if (queryErr) throw queryErr;
      setTrashedDocs(data || []);
    } catch (err) {
      if (String(err.message || "").includes("deleted_at")) {
        setError(
          "Soft-delete column `deleted_at` is missing in Supabase. Run supabase_migrations.sql in Supabase SQL Editor."
        );
      } else {
        setError(err.message || "Failed to load trash.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrash();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleRestore = async (docId) => {
    const prev = trashedDocs;
    setTrashedDocs((cur) => cur.filter((d) => d.id !== docId));
    const { error: restoreErr } = await supabase
      .from("documents")
      .update({ deleted_at: null })
      .eq("id", docId)
      .eq("owner_id", user.id);

    if (restoreErr) {
      setTrashedDocs(prev);
      setError(restoreErr.message || "Failed to restore document.");
    }
  };

  const handlePermanentDelete = async (docId) => {
    const prev = trashedDocs;
    setTrashedDocs((cur) => cur.filter((d) => d.id !== docId));
    const { error: deleteErr } = await supabase
      .from("documents")
      .delete()
      .eq("id", docId)
      .eq("owner_id", user.id);

    if (deleteErr) {
      setTrashedDocs(prev);
      setError(deleteErr.message || "Failed to permanently delete document.");
    }
  };

  const handleEmptyTrash = async () => {
    const prev = trashedDocs;
    setTrashedDocs([]);
    setConfirmPurgeAll(false);

    const { error: purgeErr } = await supabase
      .from("documents")
      .delete()
      .eq("owner_id", user.id)
      .not("deleted_at", "is", null);

    if (purgeErr) {
      setTrashedDocs(prev);
      setError(purgeErr.message || "Failed to empty trash.");
    }
  };

  return (
    <div className="dashboard-wrapper">
      <nav className="dashboard-navbar" aria-label="Trash navigation">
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
            {trashedDocs.length > 0 && (
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => setConfirmPurgeAll(true)}
              >
                <Trash2 size={16} />
                Empty Trash
              </button>
            )}
          </div>
        </div>
      </nav>

      <main className="dashboard-container">
        <header className="welcome-section">
          <h1 className="welcome-title">Trash &amp; Recovery</h1>
          <p className="welcome-subtitle">
            Restore accidentally deleted documents or remove them permanently.
          </p>
        </header>

        {error && (
          <div className="dashboard-inline-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}

        {confirmPurgeAll && (
          <div className="trash-confirm-banner" role="alertdialog" aria-label="Empty trash confirmation">
            <div className="trash-confirm-copy">
              <AlertTriangle size={18} />
              <span>Permanently delete all {trashedDocs.length} documents in Trash? This cannot be undone.</span>
            </div>
            <div className="trash-confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmPurgeAll(false)}>
                Cancel
              </button>
              <button type="button" className="delete-btn-confirm" onClick={handleEmptyTrash}>
                Delete Forever
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="empty-state" role="status">
            <p className="empty-state-subtitle">Loading trashed documents...</p>
          </div>
        ) : trashedDocs.length === 0 ? (
          <div className="empty-state" role="status">
            <div className="empty-state-icon" aria-hidden="true">
              <Trash2 size={44} />
            </div>
            <h2 className="empty-state-title">Trash is empty</h2>
            <p className="empty-state-subtitle">
              Documents you move to Trash will appear here so you can restore them anytime.
            </p>
          </div>
        ) : (
          <ul className="trash-list">
            {trashedDocs.map((doc) => (
              <li key={doc.id} className="trash-row">
                <div className="trash-row-info">
                  <div className="document-icon" aria-hidden="true">
                    <FileText size={20} />
                  </div>
                  <div>
                    <h3 className="document-title">{doc.title || "Untitled Document"}</h3>
                    <p className="document-meta">
                      Deleted {doc.deleted_at ? new Date(doc.deleted_at).toLocaleString() : "recently"}
                    </p>
                  </div>
                </div>
                <div className="trash-row-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleRestore(doc.id)}
                  >
                    <RotateCcw size={15} />
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline"
                    onClick={() => handlePermanentDelete(doc.id)}
                  >
                    <Trash2 size={15} />
                    Delete Forever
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
