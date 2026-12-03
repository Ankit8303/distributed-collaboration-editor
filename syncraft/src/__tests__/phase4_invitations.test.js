import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockNavigate = jest.fn();
let mockTokenParam = "tok-abc-123";

jest.mock(
  "react-router-dom",
  () => ({
    useNavigate: () => mockNavigate,
    useParams: () => ({ token: mockTokenParam }),
  }),
  { virtual: true }
);

const mockRpc = jest.fn();
const mockCollabInsert = jest.fn();
const mockDocUpdateEq = jest.fn();
const mockInviteInsertSingle = jest.fn();
const mockInviteRevokeEq = jest.fn();
const mockInviteListOrder = jest.fn();

jest.mock("../components/supabase_client", () => ({
  supabase: {
    rpc: (...args) => mockRpc(...args),
    from: (table) => {
      if (table === "document_invitations") {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                order: (...args) => mockInviteListOrder(...args),
              }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: (...args) => mockInviteInsertSingle(...args),
            }),
          }),
          update: () => ({
            eq: (...args) => mockInviteRevokeEq(...args),
          }),
        };
      }
      if (table === "collaborators") {
        return {
          insert: (...args) => mockCollabInsert(...args),
          update: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ error: null }),
            }),
          }),
        };
      }
      if (table === "documents") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { title: "Design Doc", is_public: false }, error: null }),
            }),
          }),
          update: () => ({
            eq: (...args) => mockDocUpdateEq(...args),
          }),
        };
      }
      return {
        insert: () => Promise.resolve({ error: null }),
        select: () => ({
          eq: () => Promise.resolve({ data: [], error: null }),
        }),
      };
    },
  },
}));

import InviteAcceptPage from "../components/InviteAcceptPage";
import InviteCollaborator from "../components/InviteCollaborator";

describe("Phase 4 — Revocable Invitation Links (F28)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTokenParam = "tok-abc-123";
    mockCollabInsert.mockResolvedValue({ error: null });
    mockDocUpdateEq.mockResolvedValue({ error: null });
    mockInviteListOrder.mockResolvedValue({ data: [], error: null });
    mockInviteInsertSingle.mockResolvedValue({
      data: { id: "inv-1", token: "toknew999999999", role: "editor", revoked_at: null },
      error: null,
    });
    mockInviteRevokeEq.mockResolvedValue({ error: null });
  });

  test("InviteAcceptPage calls accept_document_invitation RPC and navigates to /collab/:docId", async () => {
    mockRpc.mockResolvedValueOnce({
      data: { ok: true, document_id: "doc-99", role: "editor" },
      error: null,
    });

    render(<InviteAcceptPage user={{ id: "u-2", email: "bob@example.com" }} />);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("accept_document_invitation", { p_token: "tok-abc-123" });
    });
    expect(mockNavigate).toHaveBeenCalledWith("/collab/doc-99", { replace: true });
  });

  test("InviteAcceptPage displays error when invitation link was revoked or expired", async () => {
    mockRpc.mockResolvedValueOnce({
      data: { ok: false, error: "This invitation link has been revoked." },
      error: null,
    });

    render(<InviteAcceptPage user={{ id: "u-2", email: "bob@example.com" }} />);

    expect(await screen.findByText(/has been revoked/i)).toBeInTheDocument();
  });

  test("InviteCollaborator can create and revoke role-based invitation links", async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });

    render(<InviteCollaborator documentId="doc-99" documentTitle="Design Doc" inviterEmail="owner@example.com" />);
    fireEvent.click(screen.getByRole("button", { name: /share/i }));

    const roleSelect = await screen.findByLabelText(/invite link role/i);
    fireEvent.change(roleSelect, { target: { value: "editor" } });
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));

    expect(await screen.findByText(/\/invite\/toknew9999… \(editor\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^revoke$/i }));
    await waitFor(() => {
      expect(mockInviteRevokeEq).toHaveBeenCalledWith("id", "inv-1");
    });
  });

  test("InviteCollaborator adds email collaborator without login lookup and toggles view-only direct link", async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const onPublicChange = jest.fn();

    render(
      <InviteCollaborator
        documentId="doc-99"
        documentTitle="Design Doc"
        inviterEmail="Cobalt Fox"
        onPublicChange={onPublicChange}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /share/i }));

    const emailInput = await screen.findByPlaceholderText(/colleague@example\.com/i);
    fireEvent.change(emailInput, { target: { value: "teammate@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /^send$/i }));

    await waitFor(() => {
      expect(mockCollabInsert).toHaveBeenCalledWith([
        expect.objectContaining({
          document_id: "doc-99",
          email: "teammate@example.com",
          role: "editor",
        }),
      ]);
    });
    expect(await screen.findByText(/added teammate@example\.com as editor/i)).toBeInTheDocument();

    const publicSwitch = screen.getByRole("switch");
    fireEvent.click(publicSwitch);

    await waitFor(() => {
      expect(onPublicChange).toHaveBeenCalledWith(true);
    });
    expect(screen.getByLabelText("Collaboration link").value).toContain("/collab/doc-99?mode=view");
  });
});
