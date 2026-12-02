export default function EditorStatusBar({ words, chars, isLiveSynced }) {
  return (
    <footer className="editor-statusbar" role="status" aria-live="polite">
      <span>
        {words} {words === 1 ? "word" : "words"}
      </span>
      <span aria-hidden="true">·</span>
      <span>{chars} characters</span>
      <span aria-hidden="true">·</span>
      <span>{isLiveSynced ? "Live CRDT Sync Active" : "Saved Locally (IndexedDB)"}</span>
    </footer>
  );
}
