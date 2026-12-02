/**
 * Pure multi-criteria filter for Global Search & Advanced Filters (F56, F57).
 */
export function filterDocuments(
  docs,
  {
    query = "",
    ownership = "all",
    workspaceId = "all",
    visibility = "all",
    dateRange = "all",
    currentUserId = null,
    nowMs = Date.now(),
  } = {}
) {
  const q = (query || "").trim().toLowerCase();

  return (docs || []).filter((doc) => {
    if (doc.deleted_at) return false;

    if (q) {
      const titleMatch = (doc.title || "Untitled Document")
        .toLowerCase()
        .includes(q);
      if (!titleMatch) return false;
    }

    if (ownership === "mine" && currentUserId && doc.owner_id !== currentUserId) {
      return false;
    }
    if (ownership === "shared" && currentUserId && doc.owner_id === currentUserId) {
      return false;
    }

    if (workspaceId === "personal" && doc.workspace_id) {
      return false;
    }
    if (
      workspaceId !== "all" &&
      workspaceId !== "personal" &&
      doc.workspace_id !== workspaceId
    ) {
      return false;
    }

    if (visibility === "public" && !doc.is_public) return false;
    if (visibility === "private" && doc.is_public) return false;

    if (dateRange !== "all") {
      const ts = new Date(doc.updated_at || doc.created_at || 0).getTime();
      const diffMs = Math.max(0, nowMs - ts);
      const dayMs = 24 * 60 * 60 * 1000;
      if (dateRange === "today" && diffMs > dayMs) return false;
      if (dateRange === "7d" && diffMs > 7 * dayMs) return false;
      if (dateRange === "30d" && diffMs > 30 * dayMs) return false;
    }

    return true;
  });
}
