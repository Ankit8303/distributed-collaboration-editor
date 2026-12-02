import { useEffect, useState } from "react";
import {
  FileText,
  Users,
  BookOpen,
  Microscope,
  Sun,
  X,
  ArrowRight,
} from "lucide-react";
import { DOCUMENT_TEMPLATES } from "../utils/templates";

const TEMPLATE_ICONS = {
  blank: FileText,
  "meeting-notes": Users,
  "project-docs": BookOpen,
  "research-notes": Microscope,
  "daily-journal": Sun,
};

export default function TemplatePickerModal({ isOpen, onClose, onSelectTemplate, creating }) {
  const [selectedId, setSelectedId] = useState("blank");

  useEffect(() => {
    if (!isOpen) return;
    setSelectedId("blank");
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedTemplate =
    DOCUMENT_TEMPLATES.find((t) => t.id === selectedId) || DOCUMENT_TEMPLATES[0];

  return (
    <div
      className="template-modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="template-picker-title"
    >
      <div className="template-modal" onClick={(e) => e.stopPropagation()}>
        <div className="template-modal-header">
          <div>
            <h3 id="template-picker-title">Create New Document</h3>
            <p className="template-modal-subtitle">
              Start with a blank canvas or pick a structured template.
            </p>
          </div>
          <button
            type="button"
            className="rename-modal-close"
            onClick={onClose}
            aria-label="Close template picker"
          >
            <X size={18} />
          </button>
        </div>

        <div className="template-grid" role="radiogroup" aria-label="Document templates">
          {DOCUMENT_TEMPLATES.map((tpl) => {
            const Icon = TEMPLATE_ICONS[tpl.id] || FileText;
            const isSelected = tpl.id === selectedId;
            return (
              <button
                key={tpl.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`template-card ${isSelected ? "selected" : ""}`}
                onClick={() => setSelectedId(tpl.id)}
                onDoubleClick={() => !creating && onSelectTemplate(tpl)}
              >
                <div className="template-card-top">
                  <div className="template-icon-box" aria-hidden="true">
                    <Icon size={20} />
                  </div>
                  <span className="template-category">{tpl.category}</span>
                </div>
                <strong className="template-name">{tpl.name}</strong>
                <span className="template-desc">{tpl.description}</span>
              </button>
            );
          })}
        </div>

        <div className="template-modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={creating}
            onClick={() => onSelectTemplate(selectedTemplate)}
          >
            {creating ? "Creating..." : `Create ${selectedTemplate.name}`}
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
