/**
 * Prevents circular parent folder references (F54).
 */
export function wouldCreateFolderCycle(folders, folderId, targetParentId) {
  if (!targetParentId) return false;
  if (folderId === targetParentId) return true;

  const byId = new Map((folders || []).map((f) => [f.id, f]));
  const visited = new Set([folderId]);
  let cursor = byId.get(targetParentId);

  while (cursor) {
    if (visited.has(cursor.id)) return true;
    visited.add(cursor.id);
    cursor = cursor.parent_folder_id ? byId.get(cursor.parent_folder_id) : null;
  }
  return false;
}

/**
 * Organizes flat folders list into a nested tree ordered by name.
 */
export function buildFolderTree(folders, parentId = null) {
  return (folders || [])
    .filter((f) => (f.parent_folder_id || null) === parentId)
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
    .map((folder) => ({
      ...folder,
      children: buildFolderTree(folders, folder.id),
    }));
}

/**
 * Builds breadcrumb trail from root down to activeFolderId.
 */
export function getFolderBreadcrumb(folders, activeFolderId) {
  if (!activeFolderId) return [];
  const byId = new Map((folders || []).map((f) => [f.id, f]));
  const trail = [];
  const seen = new Set();
  let cur = byId.get(activeFolderId);

  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    trail.unshift(cur);
    cur = cur.parent_folder_id ? byId.get(cur.parent_folder_id) : null;
  }
  return trail;
}
