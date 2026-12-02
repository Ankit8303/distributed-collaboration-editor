import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "./supabase_client";
import { filterDocuments } from "../utils/documentFilter";
import { ArrowLeft, Search, FileText, Globe, Lock } from "lucide-react";
import "./Documents.css";

export default function SearchPage({ user }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [docs, setDocs] = useState([]);
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const [ownership, setOwnership] = useState("all");
  const [workspaceId, setWorkspaceId] = useState("all");
  const [visibility, setVisibility] = useState("all");
  const [dateRange, setDateRange] = useState("all");

  useEffect(() => {
    let active = true;
    const loadSearchData = async () => {
      if (!user?.id) return;
      setLoading(true);
      setError("");
      try {
        const { data: ownedDocs, error: ownedErr } = await supabase
          .from("documents")
          .select("*")
          .eq("owner_id", user.id)
          .order("created_at", { ascending: false });

        if (ownedErr) throw ownedErr;

        const { data: collabRows } = await supabase
          .from("collaborators")
          .select("document_id")
          .eq("user_id", user.id);

        let sharedDocs = [];
        const collabIds = (collabRows || []).map((c) => c.document_id).filter(Boolean);
        if (collabIds.length > 0) {
          const { data: colData } = await supabase
            .from("documents")
            .select("*")
            .in("id", collabIds);
          sharedDocs = colData || [];
        }

        const { data: wsRows } = await supabase
          .from("workspaces")
          .select("id, name");

        if (!active) return;
        const mapById = new Map();
        [...(ownedDocs || []), ...sharedDocs].forEach((d) => mapById.set(d.id, d));
        setDocs(Array.from(mapById.values()));
        setWorkspaces(wsRows || []);
      } catch (err) {
        if (active) setError(err.message || "Failed to search documents.");
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSearchData();
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query.trim());
    setSearchParams(next, { replace: true });
  }, [query, setSearchParams]);

  const results = useMemo(
    () =>
      filterDocuments(docs, {
        query,
        ownership,
        workspaceId,
        visibility,
        dateRange,
        currentUserId: user?.id,
      }),
    [docs, query, ownership, workspaceId, visibility, dateRange, user?.id]
  );

  return (
    <div className="dashboard-wrapper">
      <nav className="dashboard-navbar" aria-label="Search navigation">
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
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate("/workspaces")}
            >
              Workspaces
            </button>
          </div>
        </div>
      </nav>

      <main className="dashboard-container">
        <header className="welcome-section">
          <h1 className="welcome-title">Global Search &amp; Filters</h1>
          <p className="welcome-subtitle">
            Search across personal and team workspace documents by owner, date range, and visibility.
          </p>

          <div className="search-filter-bar">
            <div className="search-box" style={{ flex: 2 }}>
              <Search size={18} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                placeholder="Search across all accessible documents..."
                aria-label="Global document search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <select
              aria-label="Filter by ownership"
              value={ownership}
              onChange={(e) => setOwnership(e.target.value)}
              className="advanced-filter-select"
            >
              <option value="all">All Creators</option>
              <option value="mine">Owned by Me</option>
              <option value="shared">Shared with Me</option>
            </select>

            <select
              aria-label="Filter by workspace"
              value={workspaceId}
              onChange={(e) => setWorkspaceId(e.target.value)}
              className="advanced-filter-select"
            >
              <option value="all">All Workspaces</option>
              <option value="personal">Personal Only</option>
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by visibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              className="advanced-filter-select"
            >
              <option value="all">Any Visibility</option>
              <option value="public">Public</option>
              <option value="private">Private</option>
            </select>

            <select
              aria-label="Filter by date range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              className="advanced-filter-select"
            >
              <option value="all">Any Time</option>
              <option value="today">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
            </select>
          </div>
        </header>

        {error && (
          <div className="dashboard-inline-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="empty-state" role="status">
            <p className="empty-state-subtitle">Searching documents...</p>
          </div>
        ) : results.length === 0 ? (
          <div className="empty-state" role="status">
            <FileText size={42} />
            <h2 className="empty-state-title">No matching documents</h2>
            <p className="empty-state-subtitle">
              Try adjusting your search query or filter criteria.
            </p>
          </div>
        ) : (
          <ul className="trash-list">
            {results.map((doc) => (
              <li key={doc.id} className="trash-row">
                <div className="trash-row-info">
                  <FileText size={20} />
                  <div>
                    <button
                      type="button"
                      className="ws-doc-link"
                      onClick={() => navigate(`/documents/${user.id}/${doc.id}`)}
                    >
                      {doc.title || "Untitled Document"}
                    </button>
                    <p className="document-meta">
                      {doc.owner_id === user?.id ? "Owned by you" : "Shared with you"} ·{" "}
                      {new Date(doc.updated_at || doc.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <span className="collab-badge" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {doc.is_public ? <Globe size={12} /> : <Lock size={12} />}
                  {doc.is_public ? "Public" : "Private"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
