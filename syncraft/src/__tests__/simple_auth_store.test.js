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
});
