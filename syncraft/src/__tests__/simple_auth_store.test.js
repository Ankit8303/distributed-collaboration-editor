import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { simpleAuth } from "../components/simple_auth";
import { localDb } from "../components/local_db";
import { supabase } from "../components/supabase_client";
import Documents from "../components/documents";

jest.mock(
  "react-router-dom",
  () => ({
    useNavigate: () => jest.fn(),
    useSearchParams: () => [new URLSearchParams(), jest.fn()],
  }),
  { virtual: true }
);

describe("Simple Auth & Local DB end-to-end (no Supabase signup)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("signUp -> signOut -> signInWithPassword works immediately", async () => {
    const signup = await simpleAuth.signUp({
      email: "AshwaniC270@gmail.com",
      password: "mypassword1",
      options: { data: { full_name: "Ashwani" } },
    });

    expect(signup.error).toBeNull();
    expect(signup.data.user.email).toBe("ashwanic270@gmail.com");
    expect(signup.data.session.access_token).toBeTruthy();

    const dup = await simpleAuth.signUp({
      email: "ashwanic270@gmail.com",
      password: "mypassword1",
      options: { data: { full_name: "Ashwani" } },
    });
    expect(dup.error).toBeTruthy();

    await simpleAuth.signOut();
    const afterLogout = await simpleAuth.getSession();
    expect(afterLogout.data.session).toBeNull();

    const badLogin = await simpleAuth.signInWithPassword({
      email: "ashwanic270@gmail.com",
      password: "wrongpassword",
    });
    expect(badLogin.error).toBeTruthy();

    const goodLogin = await simpleAuth.signInWithPassword({
      email: "  ashwanic270@gmail.com ",
      password: "mypassword1",
    });
    expect(goodLogin.error).toBeNull();
    expect(goodLogin.data.user.id).toBe(signup.data.user.id);
    expect(goodLogin.data.session.access_token).toBeTruthy();
  });

  test("localDb supports documents CRUD, single PGRST116, and rpc", async () => {
    const inserted = await localDb
      .from("documents")
      .insert([{ title: "My Doc", owner_id: "u-1" }])
      .select()
      .single();

    expect(inserted.error).toBeNull();
    expect(inserted.data.title).toBe("My Doc");

    const listed = await localDb
      .from("documents")
      .select("*")
      .eq("owner_id", "u-1")
      .order("created_at", { ascending: false });

    expect(listed.error).toBeNull();
    expect(listed.data).toHaveLength(1);

    const missingCollab = await localDb
      .from("collaborators")
      .select("role")
      .eq("document_id", inserted.data.id)
      .eq("user_id", "u-1")
      .single();

    expect(missingCollab.data).toBeNull();
    expect(missingCollab.error.code).toBe("PGRST116");
  });

  test("Documents dashboard renders cleanly with unmocked local supabase client (including channel)", async () => {
    const ch = supabase.channel("test-ch").on("postgres_changes", {}, () => {}).subscribe();
    expect(ch).toBeTruthy();
    await supabase.removeChannel(ch);

    const signup = await simpleAuth.signUp({
      email: "dashboard@example.com",
      password: "mypassword1",
      options: { data: { full_name: "Dashboard User" } },
    });
    expect(signup.error).toBeNull();

    render(<Documents />);

    await waitFor(() => {
      expect(screen.getByText(/welcome back/i)).toBeTruthy();
      expect(screen.getByText(/your documents/i)).toBeTruthy();
    });
  });

  test("localDb RPCs (get_user_by_email, accept_document_invitation), range(), and realtime channels work", async () => {
    const owner = await simpleAuth.signUp({
      email: "owner@example.com",
      password: "password123",
      options: { data: { full_name: "Owner" } },
    });
    const invitee = await simpleAuth.signUp({
      email: "teammate@example.com",
      password: "password123",
      options: { data: { full_name: "Teammate" } },
    });

    // p_email returns array for InviteCollaborator
    const arrRes = await localDb.rpc("get_user_by_email", { p_email: "OWNER@example.com" });
    expect(arrRes.data).toHaveLength(1);
    expect(arrRes.data[0].id).toBe(owner.data.user.id);

    // user_email returns scalar id for WorkspaceDetailPage
    const scalarRes = await localDb.rpc("get_user_by_email", { user_email: "teammate@example.com" });
    expect(scalarRes.data).toBe(invitee.data.user.id);

    // Realtime channel receives INSERT events
    const received = [];
    const ch = supabase
      .channel("doc-comments-doc-1")
      .on(
        "postgres_changes",
        { event: "INSERT", table: "document_comments", filter: "document_id=eq.doc-1" },
        (payload) => received.push(payload.new)
      )
      .subscribe();

    await localDb.from("document_comments").insert([
      { document_id: "doc-1", body: "Hello realtime", author_id: owner.data.user.id },
    ]);
    expect(received).toHaveLength(1);
    expect(received[0].body).toBe("Hello realtime");
    await supabase.removeChannel(ch);

    // document_invitations + accept_document_invitation
    await localDb.from("document_invitations").insert([
      { document_id: "doc-1", token: "tok-123", role: "editor", created_by: owner.data.user.id },
    ]);
    const accepted = await localDb.rpc("accept_document_invitation", { p_token: "tok-123" });
    expect(accepted.error).toBeNull();
    expect(accepted.data.ok).toBe(true);
    expect(accepted.data.document_id).toBe("doc-1");

    // Duplicate collaborator insert returns 23505
    const dupCollab = await localDb.from("collaborators").insert([
      { document_id: "doc-1", user_id: invitee.data.user.id, role: "viewer" },
    ]);
    expect(dupCollab.error.code).toBe("23505");

    // range(from, to) works for snapshot pruning
    await localDb.from("document_versions").insert([
      { doc_id: "doc-1", snapshot: "a", is_auto_save: true },
      { doc_id: "doc-1", snapshot: "b", is_auto_save: true },
      { doc_id: "doc-1", snapshot: "c", is_auto_save: true },
    ]);
    const ranged = await localDb
      .from("document_versions")
      .select("id")
      .eq("doc_id", "doc-1")
      .range(1, 2);
    expect(ranged.data).toHaveLength(2);
  });
});
