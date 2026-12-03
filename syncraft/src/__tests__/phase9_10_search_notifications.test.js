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

const mockNotifLimit = jest.fn();
const mockUpdateEq = jest.fn();

jest.mock("../components/supabase_client", () => ({
  supabase: {
    channel: () => ({
      on: function () {
        return this;
      },
      subscribe: function () {
        return this;
      },
    }),
    removeChannel: jest.fn(),
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: (...args) => mockNotifLimit(...args),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: (...args) => mockUpdateEq(...args),
        }),
      }),
    }),
  },
}));

import { filterDocuments } from "../utils/documentFilter";
import NotificationsPage from "../components/NotificationsPage";
import NotificationBell from "../components/NotificationBell";

describe("Phase 9 & 10 — Global Search Filters & Notification Center (F56, F57, F59)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateEq.mockResolvedValue({ error: null });
    mockNotifLimit.mockResolvedValue({
      data: [
        {
          id: "n-1",
          document_id: "doc-1",
          event_type: "mention",
          message: "Bob mentioned you in Roadmap",
          is_read: false,
          created_at: "2026-11-26T05:00:00Z",
        },
        {
          id: "n-2",
          document_id: "doc-2",
          event_type: "invite",
          sender_email: "cara@example.com",
          document_title: "Notes",
          role: "editor",
          is_read: true,
          created_at: "2026-11-25T05:00:00Z",
        },
      ],
      error: null,
    });
  });

  test("F56 & F57: filterDocuments filters by query, ownership, workspace, visibility, and date range", () => {
    const now = new Date("2026-11-26T12:00:00Z").getTime();
    const docs = [
      {
        id: "d1",
        title: "Q4 Architecture Plan",
        owner_id: "u-1",
        workspace_id: "ws-1",
        is_public: true,
        updated_at: "2026-11-26T10:00:00Z",
        deleted_at: null,
      },
      {
        id: "d2",
        title: "Personal Journal",
        owner_id: "u-1",
        workspace_id: null,
        is_public: false,
        updated_at: "2026-10-01T10:00:00Z",
        deleted_at: null,
      },
      {
        id: "d3",
        title: "Shared Q4 Spec",
        owner_id: "u-2",
        workspace_id: "ws-1",
        is_public: false,
        updated_at: "2026-11-24T10:00:00Z",
        deleted_at: null,
      },
      {
        id: "d4",
        title: "Trashed Q4",
        owner_id: "u-1",
        workspace_id: null,
        is_public: false,
        deleted_at: "2026-11-25T00:00:00Z",
      },
    ];

    expect(filterDocuments(docs, { query: "Q4", nowMs: now }).map((d) => d.id)).toEqual([
      "d1",
      "d3",
    ]);
    expect(
      filterDocuments(docs, { ownership: "shared", currentUserId: "u-1", nowMs: now }).map((d) => d.id)
    ).toEqual(["d3"]);
    expect(
      filterDocuments(docs, { visibility: "public", nowMs: now }).map((d) => d.id)
    ).toEqual(["d1"]);
    expect(
      filterDocuments(docs, { dateRange: "7d", nowMs: now }).map((d) => d.id)
    ).toEqual(["d1", "d3"]);
    expect(
      filterDocuments(docs, { workspaceId: "personal", nowMs: now }).map((d) => d.id)
    ).toEqual(["d2"]);
  });

  test("F59: NotificationsPage filters unread alerts and supports mark-read & mark-all-read", async () => {
    render(<NotificationsPage user={{ id: "u-1", email: "alice@example.com" }} />);

    expect(await screen.findByText("Bob mentioned you in Roadmap")).toBeInTheDocument();
    expect(screen.getByText(/cara@example\.com invited you/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /unread \(1\)/i }));
    expect(screen.getByText("Bob mentioned you in Roadmap")).toBeInTheDocument();
    expect(screen.queryByText(/cara@example\.com invited you/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /mark all read/i }));
    await waitFor(() => {
      expect(mockUpdateEq).toHaveBeenCalledWith("is_read", false);
    });
  });

  test("NotificationBell ignores self-authored notifications and displays remote ones", async () => {
    mockNotifLimit.mockResolvedValueOnce({
      data: [
        {
          id: "n-self",
          document_id: "doc-1",
          sender_email: "Cobalt Fox",
          message: "Cobalt Fox commented on Doc",
          is_read: false,
          created_at: "2026-12-03T06:00:00Z",
        },
        {
          id: "n-other",
          document_id: "doc-1",
          sender_email: "Amber Owl",
          message: "Amber Owl commented on Doc",
          is_read: false,
          created_at: "2026-12-03T06:01:00Z",
        },
      ],
      error: null,
    });

    render(
      <NotificationBell
        user={{ id: "local-user", email: "user@codraft.local" }}
        variant="toolbar"
        localAuthorName="Cobalt Fox"
      />
    );

    const bellBtn = await screen.findByRole("button", { name: /notifications \(1 unread\)/i });
    fireEvent.click(bellBtn);

    expect(await screen.findByText("Amber Owl commented on Doc")).toBeInTheDocument();
    expect(screen.queryByText("Cobalt Fox commented on Doc")).not.toBeInTheDocument();
  });
});
