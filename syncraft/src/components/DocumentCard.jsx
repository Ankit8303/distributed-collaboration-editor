import { useEffect, useRef, useState } from "react";
import { FileText, MoreVertical, Edit2, Trash2, Users, Star } from "lucide-react";

function DocumentMenu({ doc, onRename, onDelete, isOwner = true }) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setIsOpen(false);
    };

    if (isOpen) {
      window.document.addEventListener("mousedown", handleClickOutside);
      window.document.addEventListener("keydown", handleKeyDown);
    }

    return () => {
      window.document.removeEventListener("mousedown", handleClickOutside);
      window.document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="document-menu" ref={menuRef}>
      <button
        type="button"
        className="card-menu"
        aria-label={`Actions for ${doc.title || "Untitled Document"}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
      >
        <MoreVertical size={18} />
      </button>

      {isOpen && (
        <div className="document-menu-dropdown" role="menu">
          {isOwner ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsOpen(false);
                  onRename();
                }}
              >
                <Edit2 size={16} />
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item delete"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsOpen(false);
                  onDelete();
                }}
              >
                <Trash2 size={16} />
                Delete
              </button>
            </>
          ) : (
            <div className="menu-item disabled">No actions available</div>
          )}
        </div>
      )}
    </div>
  );
}

export default function DocumentCard({
  doc,
  isOwner = true,
  isFavorite = false,
  onToggleFavorite,
  formattedDate,
  metaLabel,
  onOpen,
  onRename,
  onDelete,
}) {
  return (
    <li className="document-card">
      <button
        type="button"
        className="document-card-trigger"
        onClick={onOpen}
        aria-label={`Open ${doc.title || "Untitled Document"}`}
      >
        <div className="card-header">
          <div className="document-icon" aria-hidden="true">
            <FileText size={24} />
          </div>
        </div>
        <div className="card-content">
          <h3 className="document-title">{doc.title || "Untitled Document"}</h3>
          {metaLabel ? (
            <p className="document-meta">{metaLabel}</p>
          ) : isOwner ? (
            <p className="document-meta">Created {formattedDate}</p>
          ) : (
            <div className="document-footer">
              <p className="document-meta">
                <Users size={14} className="inline-icon" />
                Shared document
              </p>
              <span className="collab-badge">Collaborator</span>
            </div>
          )}
        </div>
      </button>

      <div className="card-menu-anchor card-actions-row">
        {typeof onToggleFavorite === "function" && (
          <button
            type="button"
            className={`card-favorite-btn ${isFavorite ? "active" : ""}`}
            aria-label={isFavorite ? `Remove ${doc.title || "Untitled Document"} from favorites` : `Add ${doc.title || "Untitled Document"} to favorites`}
            aria-pressed={isFavorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(doc.id);
            }}
            title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
          >
            <Star size={16} fill={isFavorite ? "currentColor" : "none"} />
          </button>
        )}
        <DocumentMenu
          doc={doc}
          onRename={onRename}
          onDelete={onDelete}
          isOwner={isOwner}
        />
      </div>
    </li>
  );
}
