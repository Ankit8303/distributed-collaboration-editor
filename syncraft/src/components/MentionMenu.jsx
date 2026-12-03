import { useEffect, useState } from "react";

export default function MentionMenu({ mentionMenu, items, onSelect, onDismiss }) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [mentionMenu?.query, items.length]);

  useEffect(() => {
    if (!mentionMenu || items.length === 0) return;

    const handleKeyDown = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        const chosen = items[selectedIndex] || items[0];
        if (chosen) onSelect(chosen);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [mentionMenu, items, selectedIndex, onSelect, onDismiss]);

  if (!mentionMenu || items.length === 0) return null;

  return (
    <div
      className="slash-menu-popover mention-menu-popover"
      style={{ top: `${mentionMenu.top}px`, left: `${mentionMenu.left}px` }}
      role="listbox"
      aria-label="Tag collaborator"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="slash-menu-header">Tag someone (@mention)</div>
      {items.map((item, idx) => (
        <button
          key={item.id || item.label}
          type="button"
          role="option"
          aria-selected={idx === selectedIndex}
          className={`slash-menu-item ${idx === selectedIndex ? "active" : ""}`}
          onMouseEnter={() => setSelectedIndex(idx)}
          onClick={() => onSelect(item)}
        >
          <span className="slash-item-title">
            <span
              className="mention-dot"
              style={{ background: item.color || "#0f766e" }}
              aria-hidden="true"
            />
            @{item.label}
          </span>
          <span className="slash-item-desc">
            {item.isLivePeer ? "Online now" : item.role || "Collaborator"}
          </span>
        </button>
      ))}
    </div>
  );
}
