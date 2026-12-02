import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "./supabase_client";
import { ArrowLeft, FolderKanban, Plus, Users, ArrowRight } from "lucide-react";
import "./Documents.css";

export default function WorkspaceDashboard({ user }) {
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError("");
    try {
      const { data: owned, error: ownedErr } = await supabase
        .from("workspaces")
        .select("*")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });

      if (ownedErr) throw ownedErr;

      const { data: memberRows } = await supabase
        .from("workspace_members")
        .select("workspace_id, role")
        .eq("user_id", user.id);

      let sharedWs = [];
      const memberIds = (memberRows || [])
        .map((m) => m.workspace_id)
        .filter((id) => !(owned || []).some((o) => o.id === id));

      if (memberIds.length > 0) {
        const { data: memberWs } = await supabase
          .from("workspaces")
          .select("*")
          .in("id", memberIds);
        sharedWs = memberWs || [];
      }

      const combined = [
        ...(owned || []).map((w) => ({ ...w, myRole: "owner" })),
        ...sharedWs.map((w) => ({
          ...w,
          myRole:
            memberRows.find((m) => m.workspace_id === w.id)?.role || "member",
        })),
      ];
      setWorkspaces(combined);
    } catch (err) {
      if (String(err.message || "").includes("workspaces")) {
        setError(
          "Workspaces table missing in Supabase. Run supabase_migrations.sql in Supabase SQL Editor."
        );
      } else {
        setError(err.message || "Failed to load workspaces.");
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  const handleCreateWorkspace = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !user?.id || creating) return;

    setCreating(true);
    setError("");
    try {
      const { data, error: insertErr } = await supabase
        .from("workspaces")
        .insert([
          {
            name: trimmed,
            description: description.trim(),
            owner_id: user.id,
          },
        ])
        .select()
        .single();

      if (insertErr) throw insertErr;

      // Ensure owner is also recorded in workspace_members
      await supabase.from("workspace_members").insert([
        {
          workspace_id: data.id,
          user_id: user.id,
          user_email: user.email || "",
          role: "owner",
        },
      ]);

      setName("");
      setDescription("");
      setWorkspaces((prev) => [{ ...data, myRole: "owner" }, ...prev]);
    } catch (err) {
      setError(err.message || "Failed to create workspace.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="dashboard-wrapper">
      <nav className="dashboard-navbar" aria-label="Workspace navigation">
        <div className="navbar-content">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate(`/my-documents/${user?.id}`)}
          >
            <ArrowLeft size={16} />
            Back to Documents
          </button>
          <div className="navbar-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate("/search")}
            >
              Global Search
            </button>
          </div>
        </div>
      </nav>

      <main className="dashboard-container">
        <header className="welcome-section">
          <h1 className="welcome-title">Team Workspaces</h1>
          <p className="welcome-subtitle">
            Organize team projects, nested folders, members, and shared activity.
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

        <form className="workspace-create-card" onSubmit={handleCreateWorkspace}>
          <div className="workspace-create-fields">
            <input
              type="text"
              placeholder="Workspace name (e.g., Engineering Docs)"
              aria-label="Workspace name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
            />
            <input
              type="text"
              placeholder="Short description (optional)"
              aria-label="Workspace description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={180}
            />
            <button type="submit" className="btn btn-primary" disabled={creating}>
              <Plus size={16} />
              {creating ? "Creating..." : "Create Workspace"}
            </button>
          </div>
        </form>

        {loading ? (
          <div className="empty-state" role="status">
            <p className="empty-state-subtitle">Loading workspaces...</p>
          </div>
        ) : workspaces.length === 0 ? (
          <div className="empty-state" role="status">
            <div className="empty-state-icon" aria-hidden="true">
              <FolderKanban size={44} />
            </div>
            <h2 className="empty-state-title">No workspaces yet</h2>
            <p className="empty-state-subtitle">
              Create your first workspace above to collaborate in structured folders.
            </p>
          </div>
        ) : (
          <ul className="documents-list">
            {workspaces.map((ws) => (
              <li key={ws.id} className="document-card">
                <button
                  type="button"
                  className="document-card-trigger"
                  onClick={() => navigate(`/workspaces/${ws.id}`)}
                >
                  <div className="card-header">
                    <div className="document-icon" aria-hidden="true">
                      <FolderKanban size={24} />
                    </div>
                  </div>
                  <div className="card-content">
                    <h3 className="document-title">{ws.name}</h3>
                    <p className="document-meta">
                      {ws.description || "Shared team workspace"}
                    </p>
                    <div className="document-footer">
                      <span className="collab-badge">
                        <Users size={12} style={{ marginRight: 4 }} />
                        {ws.myRole}
                      </span>
                      <span className="document-meta" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        Open <ArrowRight size={13} />
                      </span>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
