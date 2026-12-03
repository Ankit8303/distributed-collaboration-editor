import { useEffect, useState } from "react";

export function formatSaveStatusLabel(saveStatus, lastSavedAt, nowMs = Date.now()) {
  if (saveStatus === "saving") return "Saving…";
  if (saveStatus === "error") return "Auto-save paused (retrying)";
  if (saveStatus === "dirty") return "Unsaved edits…";
  if (saveStatus === "saved" || lastSavedAt) {
    if (!lastSavedAt) return "Saved";
    const savedTime = typeof lastSavedAt === "number" ? lastSavedAt : new Date(lastSavedAt).getTime();
    if (!Number.isFinite(savedTime)) return "Saved";
    const diffSec = Math.max(0, Math.floor((nowMs - savedTime) / 1000));
    if (diffSec < 15) return "Saved just now";
    if (diffSec < 60) return `Saved ${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `Saved ${diffMin}m ago`;
    return `Saved at ${new Date(savedTime).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  }
  return null;
}

export default function EditorStatusBar({
  words,
  chars,
  isLiveSynced,
  saveStatus = "idle",
  lastSavedAt = null,
  onRetrySave = null,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!lastSavedAt || saveStatus !== "saved") return;
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => clearInterval(interval);
  }, [lastSavedAt, saveStatus]);

  const saveLabel = formatSaveStatusLabel(saveStatus, lastSavedAt, nowMs);

  return (
    <footer className="editor-statusbar" role="status" aria-live="polite">
      <span>
        {words} {words === 1 ? "word" : "words"}
      </span>
      <span aria-hidden="true">·</span>
      <span>{chars} characters</span>
      <span aria-hidden="true">·</span>
      <span>{isLiveSynced ? "Live CRDT Sync Active" : "Saved Locally (IndexedDB)"}</span>
      {saveLabel && (
        <>
          <span aria-hidden="true">·</span>
          {saveStatus === "error" && onRetrySave ? (
            <button
              type="button"
              onClick={onRetrySave}
              className="statusbar-retry-btn"
            >
              {saveLabel} · Retry
            </button>
          ) : (
            <span className={`statusbar-save-text status-${saveStatus}`}>
              {saveLabel}
            </span>
          )}
        </>
      )}
    </footer>
  );
}
