import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "./supabase_client";
import {
  buildFolderTree,
  getFolderBreadcrumb,
  wouldCreateFolderCycle,
} from "../utils/workspaceTree";
import { logDocumentActivity } from "../utils/activity";
import {
  ArrowLeft,
  Folder,
  FolderPlus,
  FilePlus2,
  Users,
  Activity,
  FileText,
  Trash2,
} from "lucide-react";
import "./Documents.css";

function FolderTreeItem({ node, activeFolderId, onSelect, depth = 0 }) {
  return (
    <li>
      <button
        type="button"
        className={`ws-folder-item ${activeFolderId === node.id ? "active" : ""}`}
        style={{ paddingLeft: `${0.75 + depth * 1}rem` }}
        onClick={() => onSelect(node.id)}
      >
        <Folder size={15} />
        <span>{node.name}</span>
      </button>
      {node.children?.length > 0 && (
        <ul className="ws-folder-list">
          {node.children.map((child) => (
            <FolderTreeItem
              key={child.id}
              node={child}
              activeFolderId={activeFolderId}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function WorkspaceDetailPage({ user }) {
  const { workspaceId } = useParams();
  const navigate = useNavigate();

  const [workspace, setWorkspace] = useState(null);
  const [folders, setFolders] = useState([]);
  const [docs, setDocs] = useState([]);
  const [members, setMembers] = useState([]);
  const [activities, setActivities] = useState([]);
  const [activeFolderId, setActiveFolderId] = useState(null);
  const [activeSection, setActiveSection] = useState("documents");

  const [folderName, setFolderName] = useState("");
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [newMemberRole, setNewMemberRole] = useState("member");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const loadWorkspaceData = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const [{ data: wsData, error: wsErr }, { data: folderData }, { data: docData }, { data: memberData }, { data: actData }] =
        await Promise.all([
          supabase.from("workspaces").select("*").eq("id", workspaceId).single(),
          supabase.from("folders").select("*").eq("workspace_id", workspaceId).order("name"),
          supabase.from("documents").select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }),
          supabase.from("workspace_members").select("*").eq("workspace_id", workspaceId),
          supabase
            .from("document_activities")
            .select("*")
            .eq("workspace_id", workspaceId)
            .order("created_at", { ascending: false })
            .limit(40),
        ]);

      if (wsErr) throw wsErr;
      setWorkspace(wsData);
      setFolders(folderData || []);
      setDocs((docData || []).filter((d) => !d.deleted_at));
      setMembers(memberData || []);
      setActivities(actData || []);
    } catch (err) {
      setError(err.message || "Failed to load workspace details.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);
  const breadcrumbs = useMemo(
    () => getFolderBreadcrumb(folders, activeFolderId),
    [folders, activeFolderId]
  );

  const visibleDocs = useMemo(
    () =>
      docs.filter((d) =>
        activeFolderId ? d.folder_id === activeFolderId : !d.folder_id
      ),
    [docs, activeFolderId]
  );

  const handleCreateFolder = async (e) => {
    e.preventDefault();
    const trimmed = folderName.trim();
    if (!trimmed || !workspaceId || !user?.id) return;

    const { data, error: folderErr } = await supabase
      .from("folders")
      .insert([
        {
          workspace_id: workspaceId,
          parent_folder_id: activeFolderId,
          name: trimmed,
          created_by: user.id,
        },
      ])
      .select()
      .single();

    if (folderErr) {
      setError(folderErr.message || "Could not create folder.");
      return;
    }

    setFolders((prev) => [...prev, data]);
    setFolderName("");
    setStatusMsg(`Folder "${trimmed}" created.`);
    await logDocumentActivity({
      workspaceId,
      actorId: user.id,
      actorEmail: user.email,
      actionType: "folder_created",
      summary: `${user.email || "Member"} created folder "${trimmed}"`,
    });
  };

  const handleCreateWorkspaceDocument = async () => {
    if (!user?.id || !workspaceId) return;
    const { data, error: docErr } = await supabase
      .from("documents")
      .insert([
        {
          title: "Untitled Document",
          owner_id: user.id,
          workspace_id: workspaceId,
          folder_id: activeFolderId,
        },
      ])
      .select()
      .single();

    if (docErr) {
      setError(docErr.message || "Failed to create workspace document.");
      return;
    }

    await logDocumentActivity({
      documentId: data.id,
      workspaceId,
      actorId: user.id,
      actorEmail: user.email,
      actionType: "document_created",
      summary: `${user.email || "Member"} created a document in workspace`,
    });

    navigate(`/documents/${user.id}/${data.id}`);
  };

  const handleMoveDocToFolder = async (docId, targetFolderId) => {
    const nextFolder = targetFolderId || null;
    if (wouldCreateFolderCycle(folders, nextFolder, null)) return;
    const { error: updErr } = await supabase
      .from("documents")
      .update({ folder_id: nextFolder })
      .eq("id", docId);

    if (updErr) {
      setError(updErr.message || "Could not move document.");
      return;
    }
    setDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, folder_id: nextFolder } : d))
    );
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    const trimmed = newMemberEmail.trim().toLowerCase();
    if (!trimmed || !workspaceId || !user?.id) return;
    setError("");
    setStatusMsg("");

    const { data: resolvedUserData, error: rpcErr } = await supabase.rpc(
      "get_user_by_email",
      { user_email: trimmed }
    );
    const resolvedUserId = Array.isArray(resolvedUserData)
      ? resolvedUserData[0]?.id
      : resolvedUserData;

    if (rpcErr || !resolvedUserId) {
      setError("No registered user found with email " + trimmed);
      return;
    }

    const { data, error: insertErr } = await supabase
      .from("workspace_members")
      .insert([
        {
          workspace_id: workspaceId,
          user_id: resolvedUserId,
          user_email: trimmed,
          role: newMemberRole,
        },
      ])
      .select()
      .single();

    if (insertErr) {
      setError(insertErr.message || "Could not add workspace member.");
      return;
    }

    setMembers((prev) => [...prev, data]);
    setNewMemberEmail("");
    setStatusMsg(`Added ${trimmed} as ${newMemberRole}.`);
    await logDocumentActivity({
      workspaceId,
      actorId: user.id,
      actorEmail: user.email,
      actionType: "member_added",
      summary: `${user.email || "Owner"} added ${trimmed} to workspace (${newMemberRole})`,
    });
  };

  const handleRemoveMember = async (memberId) => {
    const prev = members;
    setMembers((cur) => cur.filter((m) => m.id !== memberId));
    const { error: delErr } = await supabase
      .from("workspace_members")
      .delete()
      .eq("id", memberId);
    if (delErr) {
      setMembers(prev);
      setError(delErr.message || "Could not remove member.");
    }
  };

  return (
    <div className="dashboard-wrapper">
      <nav className="dashboard-navbar" aria-label="Workspace detail navigation">
        <div className="navbar-content">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate("/workspaces")}
          >
            <ArrowLeft size={16} />
            All Workspaces
          </button>

          <div className="navbar-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleCreateWorkspaceDocument}
            >
              <FilePlus2 size={16} />
              New Workspace Doc
            </button>
          </div>
        </div>
      </nav>

      <main className="dashboard-container">
        <header className="welcome-section">
          <h1 className="welcome-title">{workspace?.name || "Workspace"}</h1>
          <p className="welcome-subtitle">
            {workspace?.description || "Organize folders, members, and team activity."}
          </p>

          <div className="filter-tabs" role="tablist" aria-label="Workspace sections" style={{ marginTop: "1rem" }}>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === "documents"}
              className={`filter-tab ${activeSection === "documents" ? "active" : ""}`}
              onClick={() => setActiveSection("documents")}
            >
              Documents &amp; Folders
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === "members"}
              className={`filter-tab ${activeSection === "members" ? "active" : ""}`}
              onClick={() => setActiveSection("members")}
            >
              Members ({members.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === "activity"}
              className={`filter-tab ${activeSection === "activity" ? "active" : ""}`}
              onClick={() => setActiveSection("activity")}
            >
              Activity ({activities.length})
            </button>
          </div>
        </header>

        {error && (
          <div className="dashboard-inline-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}
        {statusMsg && (
          <div className="profile-feedback success" role="status" style={{ marginBottom: "1rem" }}>
            {statusMsg}
          </div>
        )}

        {loading ? (
          <div className="empty-state" role="status">
            <p className="empty-state-subtitle">Loading workspace...</p>
          </div>
        ) : activeSection === "documents" ? (
          <div className="ws-browser-grid">
            <aside className="ws-folder-sidebar" aria-label="Workspace folders">
              <form className="ws-folder-form" onSubmit={handleCreateFolder}>
                <input
                  type="text"
                  placeholder={activeFolderId ? "New subfolder name" : "New folder name"}
                  aria-label="New folder name"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  maxLength={60}
                />
                <button type="submit" className="btn btn-secondary" title="Create folder">
                  <FolderPlus size={16} />
                </button>
              </form>

              <ul className="ws-folder-list">
                <li>
                  <button
                    type="button"
                    className={`ws-folder-item ${activeFolderId === null ? "active" : ""}`}
                    onClick={() => setActiveFolderId(null)}
                  >
                    <Folder size={15} />
                    <span>Root (All Unfiled Docs)</span>
                  </button>
                </li>
                {folderTree.map((node) => (
                  <FolderTreeItem
                    key={node.id}
                    node={node}
                    activeFolderId={activeFolderId}
                    onSelect={setActiveFolderId}
                  />
                ))}
              </ul>
            </aside>

            <section className="ws-docs-area">
              <nav className="ws-breadcrumbs" aria-label="Folder breadcrumbs">
                <button
                  type="button"
                  className="ws-crumb-btn"
                  onClick={() => setActiveFolderId(null)}
                >
                  Workspace Root
                </button>
                {breadcrumbs.map((crumb) => (
                  <span key={crumb.id} className="ws-crumb-sep">
                    /{" "}
                    <button
                      type="button"
                      className="ws-crumb-btn"
                      onClick={() => setActiveFolderId(crumb.id)}
                    >
                      {crumb.name}
                    </button>
                  </span>
                ))}
              </nav>

              {visibleDocs.length === 0 ? (
                <div className="empty-state" role="status">
                  <FileText size={38} />
                  <h2 className="empty-state-title">No documents in this folder</h2>
                  <p className="empty-state-subtitle">
                    Create a new document here or move an existing workspace document into this folder.
                  </p>
                </div>
              ) : (
                <ul className="trash-list">
                  {visibleDocs.map((doc) => (
                    <li key={doc.id} className="trash-row">
                      <div className="trash-row-info">
                        <FileText size={18} />
                        <div>
                          <button
                            type="button"
                            className="ws-doc-link"
                            onClick={() => navigate(`/documents/${user.id}/${doc.id}`)}
                          >
                            {doc.title || "Untitled Document"}
                          </button>
                        </div>
                      </div>
                      <div className="trash-row-actions">
                        <select
                          aria-label={`Move ${doc.title || "document"} to folder`}
                          value={doc.folder_id || ""}
                          onChange={(e) => handleMoveDocToFolder(doc.id, e.target.value)}
                          className="ws-folder-select"
                        >
                          <option value="">Workspace Root</option>
                          {folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : activeSection === "members" ? (
          <section className="ws-panel-card">
            <form className="workspace-create-fields" onSubmit={handleAddMember} style={{ marginBottom: "1rem" }}>
              <input
                type="email"
                placeholder="teammate@example.com"
                aria-label="Member email"
                value={newMemberEmail}
                onChange={(e) => setNewMemberEmail(e.target.value)}
                required
              />
              <select
                aria-label="Member role"
                value={newMemberRole}
                onChange={(e) => setNewMemberRole(e.target.value)}
              >
                <option value="admin">Admin</option>
                <option value="member">Member</option>
                <option value="viewer">Viewer</option>
              </select>
              <button type="submit" className="btn btn-primary">
                <Users size={15} />
                Add Member
              </button>
            </form>

            <ul className="trash-list">
              {members.map((m) => (
                <li key={m.id} className="trash-row">
                  <span>{m.user_email || m.user_id}</span>
                  <div className="trash-row-actions">
                    <span className="collab-badge">{m.role}</span>
                    {m.role !== "owner" && workspace?.owner_id === user?.id && (
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        onClick={() => handleRemoveMember(m.id)}
                      >
                        <Trash2 size={14} /> Remove
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="ws-panel-card">
            {activities.length === 0 ? (
              <p className="empty-state-subtitle">No workspace activity logged yet.</p>
            ) : (
              <ul className="activity-timeline">
                {activities.map((a) => (
                  <li key={a.id} className="activity-item">
                    <Activity size={16} />
                    <div>
                      <p className="activity-summary">{a.summary}</p>
                      <span className="activity-meta">
                        {a.action_type} · {new Date(a.created_at).toLocaleString()}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
