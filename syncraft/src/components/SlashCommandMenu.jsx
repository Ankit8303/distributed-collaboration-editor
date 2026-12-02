import { useEffect, useState } from "react";

export default function SlashCommandMenu({ slashMenu, items, onExecute, onDismiss }) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [slashMenu?.query, items.length]);

  useEffect(() => {
    if (!slashMenu || items.length === 0) return;

    const handleKeyDown = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        const chosen = items[selectedIndex] || items[0];
        if (chosen) onExecute(chosen);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [slashMenu, items, selectedIndex, onExecute, onDismiss]);

  if (!slashMenu || items.length === 0) return null;

  return (
    <div
      className="slash-menu-popover"
      style={{ top: `${slashMenu.top}px`, left: `${slashMenu.left}px` }}
      role="menu"
      aria-label="Insert block"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="slash-menu-header">Insert block</div>
      {items.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className={`slash-menu-item ${idx === selectedIndex ? "active" : ""}`}
          onMouseEnter={() => setSelectedIndex(idx)}
          onClick={() => onExecute(item)}
        >
          <span className="slash-item-title">{item.label}</span>
          <span className="slash-item-desc">{item.desc}</span>
        </button>
      ))}
    </div>
  );
}
