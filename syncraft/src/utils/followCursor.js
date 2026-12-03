import * as Y from "yjs";
import { relativePositionToAbsolutePosition, ySyncPluginKey } from "@tiptap/y-tiptap";

/**
 * Resolves a peer's Yjs awareness cursor (`head` or `anchor`) into an absolute ProseMirror position.
 * Returns null if the peer has not placed a cursor yet or the mapping is unavailable.
 */
export function resolvePeerCursorPos(editor, ydoc, awarenessState) {
  const relJson = awarenessState?.cursor?.head || awarenessState?.cursor?.anchor;
  if (!editor?.state || !ydoc || !relJson) return null;

  try {
    const ystate = ySyncPluginKey.getState(editor.state);
    if (!ystate?.type || !ystate?.binding?.mapping) return null;

    const absPos = relativePositionToAbsolutePosition(
      ydoc,
      ystate.type,
      Y.createRelativePositionFromJSON(relJson),
      ystate.binding.mapping
    );
    if (typeof absPos !== "number" || Number.isNaN(absPos)) return null;

    const maxPos = Math.max((editor.state.doc?.content?.size || 1) - 1, 0);
    return Math.max(0, Math.min(absPos, maxPos));
  } catch {
    return null;
  }
}

/**
 * Scrolls the viewport cleanly so the target ProseMirror position sits comfortably in view.
 */
export function scrollEditorToPos(editor, pos) {
  if (!editor?.view || typeof pos !== "number") return false;
  try {
    const coords = editor.view.coordsAtPos(pos);
    if (!coords) return false;
    const viewHeight = typeof window !== "undefined" ? window.innerHeight || 800 : 800;
    const targetTop = Math.max(0, (window.scrollY || 0) + coords.top - viewHeight * 0.35);
    window.scrollTo({ top: targetTop, behavior: "smooth" });
    return true;
  } catch {
    return false;
  }
}
