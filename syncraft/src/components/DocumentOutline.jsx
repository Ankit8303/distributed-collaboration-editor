import React, { useEffect, useState } from "react";
import { ListTree, X } from "lucide-react";

/**
 * Extracts H1–H3 headings with ProseMirror positions from an editor document.
 */
export function extractHeadings(doc) {
  if (!doc || typeof doc.descendants !== "function") return [];
  const headings = [];
  doc.descendants((node, pos) => {
    if (node?.type?.name === "heading") {
      const level = Number(node.attrs?.level || 1);
      if (level >= 1 && level <= 3) {
        const text = String(node.textContent || "").trim();
        if (text) {
          headings.push({
            id: `${pos}-${level}-${text.slice(0, 24)}`,
            level,
            text,
            pos,
          });
        }
      }
      return false;
    }
    return true;
  });
  return headings;
}

/**
 * Finds the heading position active for a given cursor position in the document.
 */
export function findActiveHeadingPos(headings, cursorPos) {
  if (!Array.isArray(headings) || headings.length === 0 || typeof cursorPos !== "number") {
    return null;
  }
  let activePos = null;
  for (const item of headings) {
    if (item.pos <= cursorPos) {
      activePos = item.pos;
    } else {
      break;
    }
  }
  return activePos ?? headings[0].pos;
}

export default function DocumentOutline({ isOpen, onClose, editor, onJumpToHeading = null }) {
  const [headings, setHeadings] = useState([]);
  const [activePos, setActivePos] = useState(null);

  useEffect(() => {
    if (!editor) {
      setHeadings([]);
      setActivePos(null);
      return;
    }

    const refreshOutline = () => {
      const next = extractHeadings(editor.state?.doc);
      setHeadings(next);
      const selFrom = editor.state?.selection?.from;
      setActivePos(findActiveHeadingPos(next, selFrom));
    };

    refreshOutline();
    editor.on("update", refreshOutline);
    editor.on("selectionUpdate", refreshOutline);
    return () => {
      editor.off("update", refreshOutline);
      editor.off("selectionUpdate", refreshOutline);
    };
  }, [editor]);

  if (!isOpen) return null;

  const handleJump = (item) => {
    setActivePos(item.pos);
    if (onJumpToHeading) {
      onJumpToHeading(item);
      return;
    }
    if (!editor) return;
    try {
      const targetPos = Math.min(
        item.pos + 1,
        Math.max((editor.state?.doc?.content?.size || 1) - 1, 0)
      );
      editor.chain().setTextSelection(targetPos).scrollIntoView().run();
      if (typeof editor.view?.coordsAtPos === "function" && typeof window !== "undefined") {
        const coords = editor.view.coordsAtPos(targetPos);
        if (coords) {
          const top = Math.max(0, (window.scrollY || 0) + coords.top - 110);
          window.scrollTo({ top, behavior: "smooth" });
        }
      }
    } catch {
      // ignore invalid position jumps
    }
  };

  return (
    <aside className="doc-outline-sidebar" aria-label="Document outline">
      <div className="doc-outline-header">
        <div className="doc-outline-title">
          <ListTree size={16} aria-hidden="true" />
          <span>Outline</span>
        </div>
        <button
          type="button"
          className="doc-outline-close"
          onClick={onClose}
          aria-label="Close document outline"
        >
          <X size={16} />
        </button>
      </div>

      {headings.length === 0 ? (
        <p className="doc-outline-empty">
          Add Heading 1, 2, or 3 blocks to navigate sections here.
        </p>
      ) : (
        <nav aria-label="Headings">
          <ul className="doc-outline-list">
            {headings.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleJump(item)}
                  className={`doc-outline-item level-${item.level} ${
                    activePos === item.pos ? "active" : ""
                  }`}
                  title={item.text}
                >
                  {item.text}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </aside>
  );
}
