import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockNavigate = jest.fn();

jest.mock(
  "react-router-dom",
  () => ({
    useNavigate: () => mockNavigate,
  }),
  { virtual: true }
);

const mockSelectOrder = jest.fn();
const mockUpdateEq = jest.fn();
const mockDeleteEq = jest.fn();

jest.mock("../components/supabase_client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          not: () => ({
            order: (...args) => mockSelectOrder(...args),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: (...args) => mockUpdateEq(...args),
        }),
      }),
      delete: () => ({
        eq: () => ({
          eq: (...args) => mockDeleteEq(...args),
        }),
      }),
    }),
  },
}));

import { DOCUMENT_TEMPLATES, getTemplateById } from "../utils/templates";
import TemplatePickerModal from "../components/TemplatePickerModal";
import DocumentCard from "../components/DocumentCard";
import TrashPage from "../components/TrashPage";

describe("Phase 2 — Templates, Favorites, Soft-Delete Trash (F11, F15, F17, F18)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSelectOrder.mockResolvedValue({
      data: [
        {
          id: "doc-trash-1",
          title: "Old Spec",
          deleted_at: "2026-11-26T08:00:00Z",
        },
      ],
      error: null,
    });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
  });

  test("F15: provides all 5 required document templates and lets user select one", () => {
    expect(DOCUMENT_TEMPLATES.map((t) => t.name)).toEqual([
      "Blank Document",
      "Meeting Notes",
      "Project Documentation",
      "Research Notes",
      "Daily Journal",
    ]);
    expect(getTemplateById("meeting-notes").html).toContain("Meeting Notes");

    const onSelect = jest.fn();
    render(
      <TemplatePickerModal
        isOpen={true}
        onClose={jest.fn()}
        onSelectTemplate={onSelect}
        creating={false}
      />
    );

    fireEvent.click(screen.getByRole("radio", { name: /meeting notes/i }));
    fireEvent.click(screen.getByRole("button", { name: /create meeting notes/i }));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "meeting-notes", defaultTitle: "Meeting Notes" })
    );
  });

  test("F17: DocumentCard favorite star triggers onToggleFavorite with document id", () => {
    const onToggleFavorite = jest.fn();
    render(
      <ul>
        <DocumentCard
          doc={{ id: "doc-fav-1", title: "Roadmap", created_at: "2026-11-26T00:00:00Z" }}
          isOwner={true}
          isFavorite={false}
          onToggleFavorite={onToggleFavorite}
          formattedDate="Today"
          onOpen={jest.fn()}
          onRename={jest.fn()}
          onDelete={jest.fn()}
        />
      </ul>
    );

    const favBtn = screen.getByRole("button", { name: /add roadmap to favorites/i });
    fireEvent.click(favBtn);
    expect(onToggleFavorite).toHaveBeenCalledWith("doc-fav-1");
  });

  test("F11 & F18: TrashPage lists soft-deleted documents and supports Restore and Delete Forever", async () => {
    render(<TrashPage user={{ id: "u-1", email: "alice@example.com" }} />);

    expect(await screen.findByText("Old Spec")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /restore/i }));
    await waitFor(() => {
      expect(mockUpdateEq).toHaveBeenCalledWith("owner_id", "u-1");
    });

    // Re-render with another trashed doc to test permanent deletion
    mockSelectOrder.mockResolvedValueOnce({
      data: [
        {
          id: "doc-trash-2",
          title: "Discard Draft",
          deleted_at: "2026-11-26T09:00:00Z",
        },
      ],
      error: null,
    });

    render(<TrashPage user={{ id: "u-1", email: "alice@example.com" }} />);
    expect(await screen.findByText("Discard Draft")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /delete forever/i }));
    await waitFor(() => {
      expect(mockDeleteEq).toHaveBeenCalledWith("owner_id", "u-1");
    });
  });
});
