import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

export function findMatchesInDoc(doc, query, caseSensitive = false) {
  if (!doc || !query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) return [];

  const matches = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const haystack = caseSensitive ? node.text : node.text.toLowerCase();
    let offset = 0;
    while (offset <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, offset);
      if (idx === -1) break;
      matches.push({
        from: pos + idx,
        to: pos + idx + query.length,
      });
      offset = idx + Math.max(1, query.length);
    }
  });
  return matches;
}

export default function FindReplaceBar({
  isOpen,
  onClose,
  editor,
  canEdit = true,
  focusReplace = false,
}) {
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [docTick, setDocTick] = useState(0);
  const findInputRef = useRef(null);
  const replaceInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    if (focusReplace && canEdit && replaceInputRef.current) {
      replaceInputRef.current.focus();
    } else {
      findInputRef.current?.focus();
    }
  }, [isOpen, focusReplace, canEdit]);

  useEffect(() => {
    if (!editor || !isOpen) return;
    const bump = () => setDocTick((t) => t + 1);
    editor.on("update", bump);
    return () => {
      editor.off("update", bump);
    };
  }, [editor, isOpen]);

  const matches = useMemo(() => {
    if (!isOpen || !editor?.state?.doc || !findText) return [];
    return findMatchesInDoc(editor.state.doc, findText, caseSensitive);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editor, findText, caseSensitive, docTick]);

  const selectMatch = useCallback(
    (index, list = matches) => {
      if (!editor || !list || list.length === 0) return;
      const safeIndex = ((index % list.length) + list.length) % list.length;
      setActiveIndex(safeIndex);
      const target = list[safeIndex];
      try {
        editor
          .chain()
          .focus()
          .setTextSelection({ from: target.from, to: target.to })
          .scrollIntoView()
          .run();
      } catch {
        // ignore selection range errors
      }
    },
    [editor, matches]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (matches.length === 0) {
      setActiveIndex(0);
      return;
    }
    const clamped = activeIndex >= matches.length ? 0 : activeIndex;
    if (clamped !== activeIndex) {
      setActiveIndex(clamped);
    }
  }, [matches.length, activeIndex, isOpen]);

  const handleFindChange = (value) => {
    setFindText(value);
    setActiveIndex(0);
    if (editor && value) {
      const nextMatches = findMatchesInDoc(editor.state.doc, value, caseSensitive);
      if (nextMatches.length > 0) {
        try {
          editor
            .chain()
            .setTextSelection({ from: nextMatches[0].from, to: nextMatches[0].to })
            .scrollIntoView()
            .run();
        } catch {
          // ignore
        }
      }
    }
  };

  const handleReplaceCurrent = () => {
    if (!editor || !canEdit || matches.length === 0) return;
    const idx = Math.min(activeIndex, matches.length - 1);
    const target = matches[idx];
    editor
      .chain()
      .focus()
      .insertContentAt({ from: target.from, to: target.to }, replaceText)
      .run();
  };

  const handleReplaceAll = () => {
    if (!editor || !canEdit || matches.length === 0) return;
    const { state, view } = editor;
    const tr = state.tr;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const m = matches[i];
      tr.insertText(replaceText, m.from, m.to);
    }
    view.dispatch(tr);
    setActiveIndex(0);
  };

  if (!isOpen) return null;

  return (
    <div
      className="find-replace-bar"
      role="dialog"
      aria-label="Find and Replace"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="find-replace-row">
        <div className="find-input-group">
          <Search size={14} className="find-input-icon" aria-hidden="true" />
          <input
            ref={findInputRef}
            type="text"
            value={findText}
            onChange={(e) => handleFindChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                selectMatch(e.shiftKey ? activeIndex - 1 : activeIndex + 1);
              }
            }}
            placeholder="Find in document..."
            aria-label="Find in document"
          />
          <span className="find-match-count">
            {findText
              ? matches.length > 0
                ? `${Math.min(activeIndex + 1, matches.length)}/${matches.length}`
                : "0/0"
              : ""}
          </span>
        </div>

        <button
          type="button"
          className={`find-case-btn ${caseSensitive ? "active" : ""}`}
          onClick={() => setCaseSensitive((prev) => !prev)}
          title="Match case"
          aria-label="Match case"
          aria-pressed={caseSensitive}
        >
          Aa
        </button>

        <button
          type="button"
          className="find-nav-btn"
          onClick={() => selectMatch(activeIndex - 1)}
          disabled={matches.length === 0}
          title="Previous match"
          aria-label="Previous match"
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          className="find-nav-btn"
          onClick={() => selectMatch(activeIndex + 1)}
          disabled={matches.length === 0}
          title="Next match"
          aria-label="Next match"
        >
          <ChevronDown size={16} />
        </button>
        <button
          type="button"
          className="find-nav-btn"
          onClick={onClose}
          title="Close Find & Replace"
          aria-label="Close Find and Replace"
        >
          <X size={16} />
        </button>
      </div>

      {canEdit && (
        <div className="find-replace-row">
          <input
            ref={replaceInputRef}
            type="text"
            className="replace-input"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleReplaceCurrent();
              }
            }}
            placeholder="Replace with..."
            aria-label="Replace with"
          />
          <button
            type="button"
            className="find-action-btn"
            onClick={handleReplaceCurrent}
            disabled={matches.length === 0}
          >
            Replace
          </button>
          <button
            type="button"
            className="find-action-btn"
            onClick={handleReplaceAll}
            disabled={matches.length === 0}
          >
            Replace All
          </button>
        </div>
      )}
    </div>
  );
}
