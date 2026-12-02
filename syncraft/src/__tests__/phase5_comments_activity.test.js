import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockCommentsOrder = jest.fn();
const mockCommentInsertSingle = jest.fn();
const mockCommentUpdateEq = jest.fn();
const mockActivitiesLimit = jest.fn();
const mockActivityInsert = jest.fn();
const mockNotificationInsert = jest.fn();
const mockRpc = jest.fn();

const mockChannelObj = {
  on: () => mockChannelObj,
  subscribe: () => mockChannelObj,
};

jest.mock("../components/supabase_client", () => ({
  supabase: {
    rpc: (...args) => mockRpc(...args),
    channel: () => mockChannelObj,
    removeChannel: jest.fn(),
    from: (table) => {
      if (table === "document_comments") {
        return {
          select: () => ({
            eq: () => ({
              order: (...args) => mockCommentsOrder(...args),
            }),
          }),
          insert: (rows) => ({
            select: () => ({
              single: () => mockCommentInsertSingle(rows),
            }),
          }),
          update: (vals) => ({
            eq: (...args) => mockCommentUpdateEq(vals, ...args),
          }),
        };
      }
      if (table === "document_activities") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: (...args) => mockActivitiesLimit(...args),
              }),
            }),
          }),
          insert: (...args) => mockActivityInsert(...args),
        };
      }
      if (table === "notifications") {
        return {
          insert: (...args) => mockNotificationInsert(...args),
        };
      }
      return {};
    },
  },
}));

import { extractMentions } from "../utils/activity";
import CommentsPanel from "../components/CommentsPanel";
import ActivityFeedPanel from "../components/ActivityFeedPanel";

describe("Phase 5 — Comments, Replies, @Mentions, Resolve & Activity Feed (F34–F39)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRpc.mockResolvedValue({
      data: [{ user_id: "u-bob", email: "bob@example.com", role: "editor" }],
      error: null,
    });
    mockCommentsOrder.mockResolvedValue({
      data: [
        {
          id: "c-1",
          document_id: "doc-1",
          parent_id: null,
          author_id: "u-owner",
          author_email: "owner@example.com",
          quote: "API contract",
          body: "Review this section",
          resolved_at: null,
          created_at: "2026-11-26T05:00:00Z",
        },
      ],
      error: null,
    });
    mockCommentInsertSingle.mockImplementation((rows) =>
      Promise.resolve({
        data: {
          id: "c-new",
          ...rows[0],
          created_at: "2026-11-26T05:05:00Z",
        },
        error: null,
      })
    );
    mockCommentUpdateEq.mockResolvedValue({ error: null });
    mockActivityInsert.mockResolvedValue({ error: null });
    mockNotificationInsert.mockResolvedValue({ error: null });
    mockActivitiesLimit.mockResolvedValue({
      data: [
        {
          id: "a-1",
          action_type: "comment_added",
          summary: 'owner@example.com commented: "Review this section"',
          created_at: "2026-11-26T05:00:00Z",
        },
      ],
      error: null,
    });
  });

  test("F36: extractMentions parses @email and @handle tokens cleanly", () => {
    expect(extractMentions("Ping @bob@example.com and @alice")).toEqual([
      "bob@example.com",
      "alice",
    ]);
  });

  test("F34–F38: CommentsPanel supports creating comment with @mention notification, replying, and resolving", async () => {
    render(
      <CommentsPanel
        isOpen={true}
        onClose={jest.fn()}
        documentId="doc-1"
        documentTitle="Master Plan"
        user={{ id: "u-owner", email: "owner@example.com" }}
        canComment={true}
      />
    );

    expect(await screen.findByText("Review this section")).toBeInTheDocument();

    const composer = screen.getByLabelText("New comment");
    fireEvent.change(composer, { target: { value: "Checking with @bob@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /post comment/i }));

    await waitFor(() => {
      expect(mockCommentInsertSingle).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(mockNotificationInsert).toHaveBeenCalled();
    });

    // Test threaded reply
    fireEvent.click(screen.getAllByRole("button", { name: /^reply$/i })[0]);
    const replyInput = screen.getByLabelText(/reply to owner@example.com/i);
    fireEvent.change(replyInput, { target: { value: "Looks solid!" } });
    fireEvent.click(screen.getByRole("button", { name: /send reply/i }));

    await waitFor(() => {
      expect(mockCommentInsertSingle).toHaveBeenCalledTimes(2);
    });

    // Test resolve comment
    fireEvent.click(screen.getAllByRole("button", { name: /resolve/i })[0]);
    await waitFor(() => {
      expect(mockCommentUpdateEq).toHaveBeenCalled();
    });
  });

  test("F29/F34: Viewer sees comments read-only without composer or resolve buttons", async () => {
    render(
      <CommentsPanel
        isOpen={true}
        onClose={jest.fn()}
        documentId="doc-1"
        documentTitle="Master Plan"
        user={{ id: "u-viewer", email: "viewer@example.com" }}
        canComment={false}
      />
    );

    expect(await screen.findByText("Review this section")).toBeInTheDocument();
    expect(screen.queryByLabelText("New comment")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /resolve/i })).not.toBeInTheDocument();
  });

  test("F39: ActivityFeedPanel renders chronological activity items", async () => {
    render(
      <ActivityFeedPanel
        isOpen={true}
        onClose={jest.fn()}
        documentId="doc-1"
      />
    );

    expect(await screen.findByText(/commented: "Review this section"/i)).toBeInTheDocument();
  });
});
