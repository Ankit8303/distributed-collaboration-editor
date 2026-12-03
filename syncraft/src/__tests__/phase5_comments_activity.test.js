import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

if (!global.crypto) {
  global.crypto = require("node:crypto").webcrypto;
}
const Y = require("yjs");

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
import {
  filterMentionCandidates,
  mergeMentionCandidates,
  parseActiveMention,
} from "../utils/mentions";
import MentionMenu from "../components/MentionMenu";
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
    expect(screen.getByText(/view-only access/i)).toBeInTheDocument();
  });

  test("CommentsPanel & ActivityFeedPanel sync across peers via Yjs and mention live awareness peers", async () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const syncDocs = () => {
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
      Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));
    };

    const awarenessStates = new Map([
      [1, { user: { name: "Cobalt Fox", color: "#1d4ed8" } }],
      [2, { user: { name: "Amber Owl", color: "#b45309" } }],
    ]);
    const mockProvider = {
      awareness: {
        clientID: 1,
        getStates: () => awarenessStates,
        on: jest.fn(),
        off: jest.fn(),
      },
    };

    render(
      <CommentsPanel
        isOpen={true}
        onClose={jest.fn()}
        documentId="doc-1"
        documentTitle="Master Plan"
        user={{ id: "local-user", email: "user@codraft.local" }}
        authorName="Cobalt Fox"
        canComment={true}
        ydoc={docA}
        provider={mockProvider}
      />
    );

    const composer = await screen.findByLabelText("New comment");
    fireEvent.change(composer, { target: { value: "Hey @amb" } });
    expect(await screen.findByRole("button", { name: /@amber owl/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /@amber owl/i }));
    expect(composer.value).toContain("@Amber Owl ");

    fireEvent.change(composer, { target: { value: "Hey @Amber Owl review this!" } });
    fireEvent.click(screen.getByRole("button", { name: /post comment/i }));

    await waitFor(() => {
      expect(docA.getMap("codraft-comments").size).toBeGreaterThanOrEqual(1);
    });

    // Sync Yjs state to peer B and render peer B's panels
    syncDocs();
    mockCommentsOrder.mockResolvedValueOnce({ data: [], error: null });
    mockActivitiesLimit.mockResolvedValueOnce({ data: [], error: null });

    render(
      <CommentsPanel
        isOpen={true}
        onClose={jest.fn()}
        documentId="doc-1"
        documentTitle="Master Plan"
        user={{ id: "local-user", email: "user@codraft.local" }}
        authorName="Amber Owl"
        canComment={true}
        ydoc={docB}
      />
    );

    expect(await screen.findByText("Hey @Amber Owl review this!")).toBeInTheDocument();
    expect(screen.getByText("Cobalt Fox")).toBeInTheDocument();

    render(
      <ActivityFeedPanel
        isOpen={true}
        onClose={jest.fn()}
        documentId="doc-1"
        ydoc={docB}
      />
    );

    expect(
      await screen.findByText(/Cobalt Fox commented: "Hey @Amber Owl review this!"/i)
    ).toBeInTheDocument();

    // Verify notification was pushed to Yjs for Amber Owl and broadcast to all other peers
    const notifs = Array.from(docB.getMap("codraft-notifications").values());
    expect(notifs.some((n) => n.target_name === "Amber Owl" && n.event_type === "mention")).toBe(true);
    expect(
      notifs.some(
        (n) =>
          n.target_name === "*" &&
          Array.isArray(n.exclude_targets) &&
          n.exclude_targets.includes("amber owl")
      )
    ).toBe(true);

    // Normal comment (without @mention) still broadcasts a notification to everyone else
    fireEvent.change(composer, { target: { value: "General feedback for everyone" } });
    fireEvent.click(screen.getAllByRole("button", { name: /post comment/i })[0]);

    await waitFor(() => {
      const latestNotifs = Array.from(docA.getMap("codraft-notifications").values());
      expect(
        latestNotifs.some(
          (n) =>
            n.target_name === "*" &&
            n.event_type === "comment" &&
            n.message.includes("General feedback for everyone")
        )
      ).toBe(true);
    });

    act(() => {
      docA.destroy();
      docB.destroy();
    });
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

  test("parseActiveMention, mergeMentionCandidates, and MentionMenu handle inline @tagging", () => {
    expect(parseActiveMention("Hello @am")).toEqual({ query: "am", rawLength: 3 });
    expect(parseActiveMention("Hey @Copper Wolf ")).toBeNull();
    expect(parseActiveMention("alice@example.com")).toBeNull();

    const awarenessStates = new Map([
      [1, { user: { name: "Self User", color: "#0f766e" } }],
      [2, { user: { name: "Amber Owl", color: "#2563eb" } }],
    ]);

    const merged = mergeMentionCandidates({
      dbCollaborators: [{ user_id: "u-bob", email: "bob@example.com", role: "editor" }],
      workspaceMembers: [{ id: "m-1", user_email: "maya@team.dev", role: "member" }],
      awarenessStates,
      localClientId: 1,
    });

    const filtered = filterMentionCandidates(merged, "am");
    expect(filtered.map((c) => c.label)).toContain("Amber Owl");
    expect(merged.map((c) => c.label)).toEqual(
      expect.arrayContaining(["Amber Owl", "bob@example.com", "maya@team.dev", "everyone"])
    );

    const onSelect = jest.fn();
    render(
      <MentionMenu
        mentionMenu={{ top: 100, left: 120, query: "", from: 0, to: 1 }}
        items={merged.slice(0, 2)}
        onSelect={onSelect}
        onDismiss={jest.fn()}
      />
    );

    fireEvent.click(screen.getByRole("option", { name: /@Amber Owl/i }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ label: "Amber Owl" }));
  });
});
