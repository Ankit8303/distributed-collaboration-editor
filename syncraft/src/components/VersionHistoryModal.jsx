import { useEffect, useRef, useState } from "react";
import "./VersionHistoryModal.css";

export function shouldCreateAutoSnapshot(previousText, currentText) {
  const prevNorm = (previousText || "").trim();
  const currNorm = (currentText || "").trim();
  if (!currNorm) return false;
  return prevNorm !== currNorm;
}

function computeLineDiff(oldText, newText) {
  const oldLines = (oldText || "").split(/\r?\n/);
  const newLines = (newText || "").split(/\r?\n/);
  const result = [];
  const maxLen = Math.max(oldLines.length, newLines.length);

  for (let i = 0; i < maxLen; i += 1) {
    const a = oldLines[i];
    const b = newLines[i];
    if (a === b) {
      if (a !== undefined) result.push({ type: "same", text: a });
    } else {
      if (a !== undefined) result.push({ type: "removed", text: a });
      if (b !== undefined) result.push({ type: "added", text: b });
    }
  }
  return result;
}

export default function VersionHistoryModal({
  versions,
  isLoading,
  onRestore,
  onPreview,
  currentText = "",
  onClose,
}) {
  const [activeTab, setActiveTab] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [previewText, setPreviewText] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const closeBtnRef = useRef(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose]);

  const manualVersions = versions.filter((v) => !v.is_auto_save);
  const autoVersions = versions.filter((v) => v.is_auto_save);

  const currentVersions =
    activeTab === "manual"
      ? manualVersions
      : activeTab === "auto"
      ? autoVersions
      : versions;

  const handlePreview = async (versionId) => {
    if (!onPreview) return;
    setSelectedId(versionId);
    setConfirmingId(null);
    setPreviewLoading(true);
    try {
      const text = await onPreview(versionId);
      setPreviewText(text ?? "");
    } finally {
      setPreviewLoading(false);
    }
  };

  const diffLines =
    previewText !== null ? computeLineDiff(currentText, previewText) : [];

  return (
    <div
      className="version-history-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="version-history-title"
    >
      <div className="version-history-modal version-history-wide" onClick={(e) => e.stopPropagation()}>
        <div className="version-history-header">
          <h3 id="version-history-title">Version History</h3>
          <button
            ref={closeBtnRef}
            type="button"
            className="version-history-close"
            onClick={onClose}
            aria-label="Close version history"
          >
            ×
          </button>
        </div>

        <div className="version-history-tabs">
          <button
            className={`version-tab ${activeTab === "all" ? "active" : ""}`}
            onClick={() => setActiveTab("all")}
          >
            All ({versions.length})
          </button>
          <button
            className={`version-tab ${activeTab === "manual" ? "active" : ""}`}
            onClick={() => setActiveTab("manual")}
          >
            Named ({manualVersions.length})
          </button>
          <button
            className={`version-tab ${activeTab === "auto" ? "active" : ""}`}
            onClick={() => setActiveTab("auto")}
          >
            Auto-saves ({autoVersions.length})
          </button>
        </div>

        <div className="version-history-body">
          <div className="version-history-content">
            {isLoading && (
              <div className="version-history-loading">
                <div className="version-loading-spinner"></div>
                <p>Loading versions...</p>
              </div>
            )}

            {!isLoading && currentVersions.length === 0 && (
              <div className="version-history-empty">
                <p>No versions in this category yet.</p>
                <span>Save your document or create a named version to track history.</span>
              </div>
            )}

            {!isLoading && currentVersions.length > 0 && (
              <ul className="version-history-list">
                {currentVersions.map((v) => (
                  <li
                    key={v.id}
                    className={`version-history-item ${selectedId === v.id ? "selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="version-info version-info-btn"
                      onClick={() => handlePreview(v.id)}
                    >
                      <div className="version-main">
                        {v.version_name ? (
                          <div className="version-name">{v.version_name}</div>
                        ) : (
                          <div className="version-date-primary">
                            {new Date(v.created_at).toLocaleString()}
                          </div>
                        )}
                        <div className="version-meta">
                          {v.version_name && (
                            <span className="version-date">
                              {new Date(v.created_at).toLocaleString()}
                            </span>
                          )}
                          <span className={`version-badge ${v.is_auto_save ? "auto" : "manual"}`}>
                            {v.is_auto_save ? "Auto-save" : "Named"}
                          </span>
                          <span className="version-author">
                            by{" "}
                            {v.author_email ||
                              (v.user_id ? `User ${String(v.user_id).slice(0, 8)}` : "System")}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="version-item-actions">
                      <button
                        type="button"
                        className="version-preview-btn"
                        onClick={() => handlePreview(v.id)}
                      >
                        Diff
                      </button>
                      {confirmingId === v.id ? (
                        <button
                          type="button"
                          className="version-restore-btn confirm"
                          onClick={() => onRestore(v.id)}
                        >
                          Confirm?
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="version-restore-btn"
                          onClick={() => setConfirmingId(v.id)}
                        >
                          Restore
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="version-diff-pane">
            <div className="version-diff-header">
              <span>Snapshot Diff vs. Current Document</span>
              {selectedId && (
                <button
                  type="button"
                  className="version-restore-btn"
                  onClick={() => onRestore(selectedId)}
                >
                  Restore Selected
                </button>
              )}
            </div>
            {previewLoading ? (
              <div className="version-diff-empty">Decoding snapshot...</div>
            ) : previewText === null ? (
              <div className="version-diff-empty">
                Click <strong>Diff</strong> on any snapshot to preview changes before restoring.
              </div>
            ) : diffLines.length === 0 ? (
              <div className="version-diff-empty">No text differences from current document.</div>
            ) : (
              <div className="version-diff-lines">
                {diffLines.map((line, idx) => (
                  <div key={idx} className={`diff-line diff-${line.type}`}>
                    <span className="diff-prefix">
                      {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                    </span>
                    <span>{line.text || "\u00A0"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
