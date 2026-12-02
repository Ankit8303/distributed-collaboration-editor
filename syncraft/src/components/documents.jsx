import { useNavigate, useSearchParams } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { supabase } from "./supabase_client";
import {
  Plus,
  LogOut,
  FileText,
  Handshake,
  Search,
  LayoutGrid,
  List,
  Sun,
  Moon,
  X,
  Trash2,
  Star,
  Clock,
  FolderKanban,
} from "lucide-react";
import "./Documents.css";
import NotificationBell from "./NotificationBell";
import DocumentCard from "./DocumentCard";
import DashboardSkeleton from "./DashboardSkeleton";
import TemplatePickerModal from "./TemplatePickerModal";
import { getInitialDarkMode, setThemeMode } from "../utils/theme";

function RenameModal({ document, onClose, onRename }) {
  const [newTitle, setNewTitle] = useState(document?.title || "Untitled Document");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || isSubmitting) return;
    setIsSubmitting(true);
    await onRename(document.id, newTitle.trim());
    setIsSubmitting(false);
  };

  return (
    <div
      className="rename-modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rename-modal-title"
    >
      <div className="rename-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rename-modal-header">
          <h3 id="rename-modal-title">Rename Document</h3>
          <button
            type="button"
            className="rename-modal-close"
            onClick={onClose}
            aria-label="Close rename dialog"
          >
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="rename-modal-content">
            <div className="rename-input-wrapper">
              <input
                ref={inputRef}
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Document name"
                maxLength={100}
                className="rename-input"
                aria-label="Document name"
                disabled={isSubmitting}
              />
              <div className="rename-char-count">{newTitle.length}/100</div>
            </div>
            <div className="rename-modal-actions">
              <button type="button" onClick={onClose} className="rename-btn-cancel">
                Cancel
              </button>
              <button type="submit" className="rename-btn-save" disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function DeleteModal({ document, onClose, onDelete }) {
  const [isDeleting, setIsDeleting] = useState(false);
  const cancelBtnRef = useRef(null);

  useEffect(() => {
    cancelBtnRef.current?.focus();
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose]);

  const handleDelete = async () => {
    setIsDeleting(true);
    await onDelete(document.id);
    setIsDeleting(false);
  };

  return (
    <div
      className="delete-modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
    >
      <div className="delete-modal" onClick={(e) => e.stopPropagation()}>
        <div className="delete-modal-header">
          <div className="delete-icon-wrapper" aria-hidden="true">
            <Trash2 size={32} />
          </div>
          <h3 id="delete-modal-title">Move to Trash?</h3>
        </div>
        <div className="delete-modal-content">
          <p>
            Are you sure you want to move{" "}
            <strong>&quot;{document?.title || "Untitled Document"}&quot;</strong>{" "}
            to Trash?
          </p>
          <p className="delete-warning">You can restore this document later from Trash.</p>
        </div>
        <div className="delete-modal-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onClose}
            className="delete-btn-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="delete-btn-confirm"
            disabled={isDeleting}
          >
            {isDeleting ? "Moving..." : "Move to Trash"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Documents({ defaultTab = "all" }) {
  const [docs, setDocs] = useState([]);
  const [colDocs, setColDocs] = useState([]);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [renameDoc, setRenameDoc] = useState(null);
  const [deleteDoc, setDeleteDoc] = useState(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [creatingDoc, setCreatingDoc] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState([]);
  const [recentViewMap, setRecentViewMap] = useState({});
  const [viewMode, setViewMode] = useState(
    () => localStorage.getItem("codraft-view") || "grid"
  );
  const [darkMode, setDarkMode] = useState(getInitialDarkMode);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const searchQuery = searchParams.get("q") || "";
  const activeTabParam = searchParams.get("tab") || defaultTab;
  const activeTab = ["all", "owned", "shared", "favorites"].includes(activeTabParam)
    ? activeTabParam
    : "all";

  const setSearchQuery = (nextQ) => {
    const next = new URLSearchParams(searchParams);
    if (nextQ) {
      next.set("q", nextQ);
    } else {
      next.delete("q");
    }
    setSearchParams(next, { replace: true });
  };

  const setActiveTab = (nextTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab && nextTab !== "all") {
      next.set("tab", nextTab);
    } else {
      next.delete("tab");
    }
    setSearchParams(next, { replace: true });
  };

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      setThemeMode(next);
      return next;
    });
  };

  const handleSetViewMode = (mode) => {
    setViewMode(mode);
    localStorage.setItem("codraft-view", mode);
  };

  useEffect(() => {
    const fetchDocs = async () => {
      try {
        setLoading(true);
        setError(null);

        const {
          data: { user: sessionUser },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) throw userError;
        const authUser = sessionUser || {
          id: "local-user",
          email: "user@codraft.local",
          user_metadata: { full_name: "CoDraft User", avatar_url: "" },
        };

        setUser(authUser);

        const { data: docsData, error: docsError } = await supabase
          .from("documents")
          .select("*")
          .eq("owner_id", authUser.id)
          .order("created_at", { ascending: false });

        if (docsError) throw docsError;
        setDocs((docsData || []).filter((d) => !d.deleted_at));

        const { data: collabData, error: collabError } = await supabase
          .from("collaborators")
          .select("document_id, role")
          .eq("user_id", authUser.id);

        if (collabError) throw collabError;

        if (collabData && collabData.length > 0) {
          const documentIds = collabData
            .map((c) => c.document_id?.trim())
            .filter(Boolean);

          if (documentIds.length > 0) {
            const { data: colDocsData, error: colDocsError } = await supabase
              .from("documents")
              .select("*")
              .filter("id", "in", `(${documentIds.map((id) => `"${id}"`).join(",")})`)
              .order("created_at", { ascending: false });

            if (colDocsError) throw colDocsError;
            setColDocs((colDocsData || []).filter((d) => !d.deleted_at));
          }
        }

        // Load favorites (best-effort DB + local cache)
        let localFavs = [];
        try {
          localFavs = JSON.parse(localStorage.getItem(`codraft-favorites-${authUser.id}`) || "[]");
        } catch {
          localFavs = [];
        }
        const { data: favData, error: favErr } = await supabase
          .from("document_favorites")
          .select("document_id")
          .eq("user_id", authUser.id);
        if (!favErr && Array.isArray(favData)) {
          const dbFavs = favData.map((f) => f.document_id);
          setFavoriteIds(Array.from(new Set(dbFavs)));
        } else {
          setFavoriteIds(Array.isArray(localFavs) ? localFavs : []);
        }

        // Load recently viewed timestamps (best-effort DB + local cache)
        let localRecent = {};
        try {
          localRecent = JSON.parse(localStorage.getItem(`codraft-recent-${authUser.id}`) || "{}");
        } catch {
          localRecent = {};
        }
        const { data: viewData, error: viewErr } = await supabase
          .from("document_views")
          .select("document_id, last_opened_at")
          .eq("user_id", authUser.id);
        const mergedRecent = { ...localRecent };
        if (!viewErr && Array.isArray(viewData)) {
          viewData.forEach((v) => {
            if (!mergedRecent[v.document_id] || v.last_opened_at > mergedRecent[v.document_id]) {
              mergedRecent[v.document_id] = v.last_opened_at;
            }
          });
        }
        setRecentViewMap(mergedRecent);
      } catch (err) {
        console.error("Error fetching documents:", err);
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchDocs();
  }, [navigate]);

  const createDocumentFromTemplate = async (template) => {
    if (!user || creatingDoc) return;
    setActionError(null);
    setCreatingDoc(true);
    try {
      const title = template?.defaultTitle || "Untitled Document";
      const { data, error: createErr } = await supabase
        .from("documents")
        .insert([{ title, owner_id: user.id }])
        .select();

      if (createErr) throw createErr;

      const newDoc = data[0];
      if (template?.id && template.id !== "blank") {
        localStorage.setItem(`codraft-pending-template-${newDoc.id}`, template.id);
      }
      setDocs((prev) => [newDoc, ...prev]);
      setShowTemplateModal(false);
      navigate(`/documents/${user.id}/${newDoc.id}`);
    } catch (err) {
      console.error("Error creating document:", err);
      setActionError("Failed to create document. Please try again.");
    } finally {
      setCreatingDoc(false);
    }
  };

  const toggleFavorite = async (docId) => {
    if (!user) return;
    const isFav = favoriteIds.includes(docId);
    const nextFavs = isFav
      ? favoriteIds.filter((id) => id !== docId)
      : [...favoriteIds, docId];

    setFavoriteIds(nextFavs);
    try {
      localStorage.setItem(`codraft-favorites-${user.id}`, JSON.stringify(nextFavs));
    } catch {
      // ignore storage quota errors
    }

    if (isFav) {
      await supabase
        .from("document_favorites")
        .delete()
        .eq("user_id", user.id)
        .eq("document_id", docId);
    } else {
      await supabase
        .from("document_favorites")
        .insert([{ user_id: user.id, document_id: docId }]);
    }
  };

  // Optimistic rename with rollback
  const handleRename = async (docId, newTitle) => {
    const previousDocs = docs;
    setActionError(null);
    setDocs((prev) =>
      prev.map((doc) => (doc.id === docId ? { ...doc, title: newTitle } : doc))
    );
    setRenameDoc(null);

    const { error: renameErr } = await supabase
      .from("documents")
      .update({ title: newTitle })
      .eq("id", docId);

    if (renameErr) {
      console.error("Error renaming document:", renameErr);
      setDocs(previousDocs);
      setActionError("Failed to rename document. Changes were reverted.");
    }
  };

  // Optimistic soft delete (move to Trash) with rollback
  const handleDelete = async (docId) => {
    const previousDocs = docs;
    setActionError(null);
    setDocs((prev) => prev.filter((doc) => doc.id !== docId));
    setDeleteDoc(null);

    const { error: deleteErr } = await supabase
      .from("documents")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", docId)
      .eq("owner_id", user.id);

    if (deleteErr) {
      console.error("Error moving document to trash:", deleteErr);
      setDocs(previousDocs);
      if (String(deleteErr.message || "").includes("deleted_at")) {
        setActionError(
          "Trash requires running supabase_migrations.sql in Supabase SQL Editor."
        );
      } else {
        setActionError("Failed to move document to Trash. Please try again.");
      }
    }
  };

  const handleLogout = async () => {
    navigate("/");
  };

  const getUserInitials = (email) => {
    if (!email) return "U";
    return email.charAt(0).toUpperCase();
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now - date);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 1) return "Today";
    if (diffDays === 2) return "Yesterday";
    if (diffDays <= 7) return `${diffDays - 1} days ago`;

    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  if (error) {
    return (
      <div className="error-container" role="alert">
        <div>
          <h2>Error: {error}</h2>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredDocs = docs.filter((doc) =>
    (doc.title || "Untitled Document").toLowerCase().includes(normalizedQuery)
  );
  const filteredColDocs = colDocs.filter((doc) =>
    (doc.title || "Untitled Document").toLowerCase().includes(normalizedQuery)
  );
  const allAccessibleDocs = [...docs.map((d) => ({ ...d, __isOwner: true })), ...colDocs.map((d) => ({ ...d, __isOwner: false }))];
  const favoriteSet = new Set(favoriteIds);
  const filteredFavoriteDocs = allAccessibleDocs.filter(
    (doc) =>
      favoriteSet.has(doc.id) &&
      (doc.title || "Untitled Document").toLowerCase().includes(normalizedQuery)
  );
  const recentDocs = allAccessibleDocs
    .map((doc) => ({
      ...doc,
      __openedAt: recentViewMap[doc.id] || doc.last_opened_at || null,
    }))
    .filter((doc) => Boolean(doc.__openedAt))
    .sort((a, b) => new Date(b.__openedAt) - new Date(a.__openedAt))
    .slice(0, 4);

  const showOwned = activeTab === "all" || activeTab === "owned";
  const showShared = activeTab === "all" || activeTab === "shared";
  const showFavorites = activeTab === "favorites";
  const showRecent = activeTab === "all" && !normalizedQuery && recentDocs.length > 0;

  return (
    <div className={`dashboard-wrapper ${darkMode ? "dark" : ""}`}>
      <nav className="dashboard-navbar" aria-label="Workspace navigation">
        <div className="navbar-content">
          <button
            type="button"
            className="user-profile user-profile-btn"
            onClick={() => navigate("/profile")}
            title="Account & Profile Settings"
            aria-label="Open profile and security settings"
          >
            <div className="user-avatar" aria-hidden="true">
              {user?.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt=""
                  className="user-avatar-img"
                />
              ) : (
                getUserInitials(user?.user_metadata?.full_name || user?.email)
              )}
            </div>
            <div className="user-details">
              <h4>{user?.user_metadata?.full_name || user?.email || "Loading workspace..."}</h4>
              <p>CoDraft Workspace · Profile</p>
            </div>
          </button>

          <div className="navbar-actions">
            <button
              type="button"
              className="btn btn-secondary theme-toggle-btn"
              onClick={toggleTheme}
              title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label="Toggle theme"
              aria-pressed={darkMode}
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            <NotificationBell user={user} variant="navbar" />

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate("/workspaces")}
              title="Team Workspaces & Folders"
            >
              <FolderKanban size={18} className="btn-icon" />
              <span className="btn-text">Workspaces</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate(`/search${searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : ""}`)}
              title="Global Search & Filters"
            >
              <Search size={18} className="btn-icon" />
              <span className="btn-text">Search</span>
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowTemplateModal(true)}
              disabled={loading || !user}
            >
              <Plus size={20} className="btn-icon" />
              <span className="btn-text">New Document</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleLogout}>
              <LogOut size={20} className="btn-icon" />
              <span className="btn-text">Home</span>
            </button>
          </div>
        </div>
      </nav>

      <main className="dashboard-container">
        <header className="welcome-section">
          <h1 className="welcome-title">Welcome back</h1>
          <p className="welcome-subtitle">Search, organize, and collaborate in real time</p>

          {actionError && (
            <div className="dashboard-inline-error" role="alert">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          )}

          <div className="dashboard-controls">
            <div className="search-box">
              <Search size={18} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                placeholder="Search documents by title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search documents"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="controls-right">
              <div className="filter-tabs" role="tablist" aria-label="Filter documents">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "all"}
                  className={`filter-tab ${activeTab === "all" ? "active" : ""}`}
                  onClick={() => setActiveTab("all")}
                >
                  All ({docs.length + colDocs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "owned"}
                  className={`filter-tab ${activeTab === "owned" ? "active" : ""}`}
                  onClick={() => setActiveTab("owned")}
                >
                  My Docs ({docs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "shared"}
                  className={`filter-tab ${activeTab === "shared" ? "active" : ""}`}
                  onClick={() => setActiveTab("shared")}
                >
                  Shared ({colDocs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "favorites"}
                  className={`filter-tab ${activeTab === "favorites" ? "active" : ""}`}
                  onClick={() => setActiveTab("favorites")}
                >
                  Favorites ({favoriteSet.size})
                </button>
              </div>

              <button
                type="button"
                className="btn btn-secondary trash-nav-btn"
                onClick={() => navigate("/trash")}
                title="Open Trash & Recovery"
              >
                <Trash2 size={16} />
                <span>Trash</span>
              </button>

              <div className="view-toggle" role="group" aria-label="Layout view">
                <button
                  type="button"
                  className={`view-btn ${viewMode === "grid" ? "active" : ""}`}
                  onClick={() => handleSetViewMode("grid")}
                  title="Grid view"
                  aria-label="Grid view"
                  aria-pressed={viewMode === "grid"}
                >
                  <LayoutGrid size={17} />
                </button>
                <button
                  type="button"
                  className={`view-btn ${viewMode === "list" ? "active" : ""}`}
                  onClick={() => handleSetViewMode("list")}
                  title="List view"
                  aria-label="List view"
                  aria-pressed={viewMode === "list"}
                >
                  <List size={17} />
                </button>
              </div>
            </div>
          </div>
        </header>

        {loading ? (
          <section className="documents-section">
            <DashboardSkeleton count={6} />
          </section>
        ) : (
          <>
            {showRecent && (
              <section className="documents-section" aria-labelledby="recent-docs-heading">
                <div className="section-header">
                  <div className="section-title-wrapper">
                    <Clock size={22} className="section-icon" aria-hidden="true" />
                    <h2 id="recent-docs-heading">Recently Viewed</h2>
                  </div>
                  <span className="document-count">
                    {recentDocs.length} recent
                  </span>
                </div>
                <ul className={`documents-list ${viewMode === "list" ? "list-view" : ""}`}>
                  {recentDocs.map((doc) => (
                    <DocumentCard
                      key={`recent-${doc.id}`}
                      doc={doc}
                      isOwner={doc.__isOwner}
                      isFavorite={favoriteSet.has(doc.id)}
                      onToggleFavorite={toggleFavorite}
                      metaLabel={`Opened ${formatDate(doc.__openedAt)}`}
                      onOpen={() => navigate(`/documents/${user.id}/${doc.id}`)}
                      onRename={() => doc.__isOwner && setRenameDoc(doc)}
                      onDelete={() => doc.__isOwner && setDeleteDoc(doc)}
                    />
                  ))}
                </ul>
              </section>
            )}

            {showFavorites && (
              <section className="documents-section" aria-labelledby="favorite-docs-heading">
                <div className="section-header">
                  <div className="section-title-wrapper">
                    <Star size={24} className="section-icon" aria-hidden="true" />
                    <h2 id="favorite-docs-heading">Favorite Documents</h2>
                  </div>
                  <span className="document-count">
                    {filteredFavoriteDocs.length} document{filteredFavoriteDocs.length !== 1 ? "s" : ""}
                  </span>
                </div>

                {filteredFavoriteDocs.length > 0 ? (
                  <ul className={`documents-list ${viewMode === "list" ? "list-view" : ""}`}>
                    {filteredFavoriteDocs.map((doc) => (
                      <DocumentCard
                        key={`fav-${doc.id}`}
                        doc={doc}
                        isOwner={doc.__isOwner}
                        isFavorite={true}
                        onToggleFavorite={toggleFavorite}
                        formattedDate={formatDate(doc.created_at)}
                        onOpen={() => navigate(`/documents/${user.id}/${doc.id}`)}
                        onRename={() => doc.__isOwner && setRenameDoc(doc)}
                        onDelete={() => doc.__isOwner && setDeleteDoc(doc)}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state" role="status">
                    <div className="empty-state-icon" aria-hidden="true">
                      <Star size={44} />
                    </div>
                    <h3 className="empty-state-title">No favorite documents yet</h3>
                    <p className="empty-state-subtitle">
                      Click the star icon on any document card to bookmark it here.
                    </p>
                  </div>
                )}
              </section>
            )}

            {showOwned && (
              <section className="documents-section" aria-labelledby="owned-docs-heading">
                <div className="section-header">
                  <div className="section-title-wrapper">
                    <FileText size={24} className="section-icon" aria-hidden="true" />
                    <h2 id="owned-docs-heading">Your Documents</h2>
                  </div>
                  <span className="document-count">
                    {filteredDocs.length} document{filteredDocs.length !== 1 ? "s" : ""}
                  </span>
                </div>

                {filteredDocs.length > 0 ? (
                  <ul
                    className={`documents-list ${viewMode === "list" ? "list-view" : ""}`}
                  >
                    {filteredDocs.map((doc) => (
                      <DocumentCard
                        key={doc.id}
                        doc={doc}
                        isOwner={true}
                        isFavorite={favoriteSet.has(doc.id)}
                        onToggleFavorite={toggleFavorite}
                        formattedDate={formatDate(doc.created_at)}
                        onOpen={() => navigate(`/documents/${user.id}/${doc.id}`)}
                        onRename={() => setRenameDoc(doc)}
                        onDelete={() => setDeleteDoc(doc)}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state" role="status">
                    <div className="empty-state-icon" aria-hidden="true">
                      <FileText size={48} />
                    </div>
                    <h3 className="empty-state-title">
                      {normalizedQuery ? "No matching documents" : "No documents yet"}
                    </h3>
                    <p className="empty-state-subtitle">
                      {normalizedQuery
                        ? "Try a different search term or clear the filter."
                        : "Create your first document to start writing together."}
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary empty-cta-btn"
                      onClick={normalizedQuery ? () => setSearchQuery("") : () => setShowTemplateModal(true)}
                    >
                      {normalizedQuery ? "Clear Search" : "Create Document"}
                    </button>
                  </div>
                )}
              </section>
            )}

            {showShared && (
              <section className="documents-section" aria-labelledby="shared-docs-heading">
                <div className="section-header">
                  <div className="section-title-wrapper">
                    <Handshake size={24} className="section-icon" aria-hidden="true" />
                    <h2 id="shared-docs-heading">Shared With You</h2>
                  </div>
                  <span className="document-count">
                    {filteredColDocs.length} document{filteredColDocs.length !== 1 ? "s" : ""}
                  </span>
                </div>

                {filteredColDocs.length > 0 ? (
                  <ul
                    className={`documents-list ${viewMode === "list" ? "list-view" : ""}`}
                  >
                    {filteredColDocs.map((doc) => (
                      <DocumentCard
                        key={doc.id}
                        doc={doc}
                        isOwner={false}
                        isFavorite={favoriteSet.has(doc.id)}
                        onToggleFavorite={toggleFavorite}
                        onOpen={() => navigate(`/documents/${user.id}/${doc.id}`)}
                        onRename={() => {}}
                        onDelete={() => {}}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state" role="status">
                    <div className="empty-state-icon" aria-hidden="true">
                      <Handshake size={48} />
                    </div>
                    <h3 className="empty-state-title">
                      {normalizedQuery
                        ? "No matching shared documents"
                        : "No shared documents"}
                    </h3>
                    <p className="empty-state-subtitle">
                      {normalizedQuery
                        ? "Try a different search term."
                        : "Documents shared with you will appear here."}
                    </p>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      {renameDoc && (
        <RenameModal
          document={renameDoc}
          onClose={() => setRenameDoc(null)}
          onRename={handleRename}
        />
      )}

      {deleteDoc && (
        <DeleteModal
          document={deleteDoc}
          onClose={() => setDeleteDoc(null)}
          onDelete={handleDelete}
        />
      )}

      <TemplatePickerModal
        isOpen={showTemplateModal}
        onClose={() => setShowTemplateModal(false)}
        onSelectTemplate={createDocumentFromTemplate}
        creating={creatingDoc}
      />
    </div>
  );
}
