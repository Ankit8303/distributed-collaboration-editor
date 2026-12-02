import {
  MdFormatBold,
  MdFormatItalic,
  MdFormatUnderlined,
  MdFormatStrikethrough,
  MdLooksOne,
  MdLooksTwo,
} from "react-icons/md";

export default function FloatingBubbleMenu({ editor, position }) {
  if (!editor || !position) return null;

  return (
    <div
      className="floating-bubble-menu"
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
      role="toolbar"
      aria-label="Text formatting"
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className={editor.isActive("bold") ? "active" : ""}
        onClick={() => editor.chain().focus().toggleBold().run()}
        title="Bold"
        aria-label="Bold"
        aria-pressed={editor.isActive("bold")}
      >
        <MdFormatBold />
      </button>
      <button
        type="button"
        className={editor.isActive("italic") ? "active" : ""}
        onClick={() => editor.chain().focus().toggleItalic().run()}
        title="Italic"
        aria-label="Italic"
        aria-pressed={editor.isActive("italic")}
      >
        <MdFormatItalic />
      </button>
      <button
        type="button"
        className={editor.isActive("underline") ? "active" : ""}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        title="Underline"
        aria-label="Underline"
        aria-pressed={editor.isActive("underline")}
      >
        <MdFormatUnderlined />
      </button>
      <button
        type="button"
        className={editor.isActive("strike") ? "active" : ""}
        onClick={() => editor.chain().focus().toggleStrike().run()}
        title="Strikethrough"
        aria-label="Strikethrough"
        aria-pressed={editor.isActive("strike")}
      >
        <MdFormatStrikethrough />
      </button>
      <button
        type="button"
        className={editor.isActive("heading", { level: 1 }) ? "active" : ""}
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        title="Heading 1"
        aria-label="Heading 1"
        aria-pressed={editor.isActive("heading", { level: 1 })}
      >
        <MdLooksOne />
      </button>
      <button
        type="button"
        className={editor.isActive("heading", { level: 2 }) ? "active" : ""}
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        title="Heading 2"
        aria-label="Heading 2"
        aria-pressed={editor.isActive("heading", { level: 2 })}
      >
        <MdLooksTwo />
      </button>
    </div>
  );
}
