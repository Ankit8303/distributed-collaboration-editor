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

const mockWsOrder = jest.fn();
const mockWsInsertSingle = jest.fn();
const mockMemberEq = jest.fn();
const mockMemberInsert = jest.fn();

jest.mock("../components/supabase_client", () => ({
  supabase: {
    from: (table) => {
      if (table === "workspaces") {
        return {
          select: () => ({
            eq: () => ({
              order: (...args) => mockWsOrder(...args),
            }),
            in: () => Promise.resolve({ data: [], error: null }),
          }),
          insert: () => ({
            select: () => ({
              single: (...args) => mockWsInsertSingle(...args),
            }),
          }),
        };
      }
      if (table === "workspace_members") {
        return {
          select: () => ({
            eq: (...args) => mockMemberEq(...args),
          }),
          insert: (...args) => mockMemberInsert(...args),
        };
      }
      return {};
    },
  },
}));

import {
  buildFolderTree,
  getFolderBreadcrumb,
  wouldCreateFolderCycle,
} from "../utils/workspaceTree";
import WorkspaceDashboard from "../components/WorkspaceDashboard";

describe("Phase 8 — Workspaces, Nested Folders & Cycle Prevention (F51–F55)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWsOrder.mockResolvedValue({
      data: [{ id: "ws-1", name: "Platform Team", description: "Core specs", owner_id: "u-1" }],
      error: null,
    });
    mockMemberEq.mockResolvedValue({ data: [], error: null });
    mockWsInsertSingle.mockResolvedValue({
      data: { id: "ws-2", name: "Mobile Apps", description: "iOS & Android", owner_id: "u-1" },
      error: null,
    });
    mockMemberInsert.mockResolvedValue({ error: null });
  });

  test("F53 & F54: buildFolderTree, getFolderBreadcrumb, and wouldCreateFolderCycle work cleanly", () => {
    const folders = [
      { id: "f-root", name: "Engineering", parent_folder_id: null },
      { id: "f-child", name: "Backend", parent_folder_id: "f-root" },
      { id: "f-leaf", name: "APIs", parent_folder_id: "f-child" },
    ];

    const tree = buildFolderTree(folders);
    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].children[0].name).toBe("APIs");

    expect(getFolderBreadcrumb(folders, "f-leaf").map((f) => f.name)).toEqual([
      "Engineering",
      "Backend",
      "APIs",
    ]);

    // Circular parent checks
    expect(wouldCreateFolderCycle(folders, "f-root", "f-root")).toBe(true);
    expect(wouldCreateFolderCycle(folders, "f-root", "f-leaf")).toBe(true);
    expect(wouldCreateFolderCycle(folders, "f-leaf", "f-root")).toBe(false);
  });

  test("F51 & F52: WorkspaceDashboard loads and creates a workspace with owner membership", async () => {
    render(<WorkspaceDashboard user={{ id: "u-1", email: "alice@example.com" }} />);

    expect(await screen.findByText("Platform Team")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Workspace name"), {
      target: { value: "Mobile Apps" },
    });
    fireEvent.change(screen.getByLabelText("Workspace description"), {
      target: { value: "iOS & Android" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create workspace/i }));

    await waitFor(() => {
      expect(mockWsInsertSingle).toHaveBeenCalled();
    });
    expect(await screen.findByText("Mobile Apps")).toBeInTheDocument();
  });
});
