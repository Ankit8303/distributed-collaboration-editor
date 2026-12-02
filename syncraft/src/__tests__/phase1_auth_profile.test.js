import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockNavigate = jest.fn();

jest.mock(
  "react-router-dom",
  () => ({
    useNavigate: () => mockNavigate,
    useLocation: () => ({ search: "?mode=signup", pathname: "/login" }),
    useSearchParams: () => [new URLSearchParams("?mode=signup"), jest.fn()],
    Link: ({ children, to, ...props }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  }),
  { virtual: true }
);

const mockSignUp = jest.fn();
const mockSignInWithPassword = jest.fn();
const mockResetPasswordForEmail = jest.fn();
const mockUpdateUser = jest.fn();
const mockUpsert = jest.fn();
const mockMaybeSingle = jest.fn();
const mockStorageUpload = jest.fn();
const mockGetPublicUrl = jest.fn();

jest.mock("../components/supabase_client", () => ({
  supabase: {
    auth: {
      signUp: (...args) => mockSignUp(...args),
      signInWithPassword: (...args) => mockSignInWithPassword(...args),
      resetPasswordForEmail: (...args) => mockResetPasswordForEmail(...args),
      updateUser: (...args) => mockUpdateUser(...args),
      signOut: jest.fn().mockResolvedValue({ error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: (...args) => mockMaybeSingle(...args),
        }),
      }),
      upsert: (...args) => mockUpsert(...args),
    }),
    storage: {
      from: () => ({
        upload: (...args) => mockStorageUpload(...args),
        getPublicUrl: (...args) => mockGetPublicUrl(...args),
      }),
    },
  },
}));

import Auth from "../components/login";
import UpdatePassword from "../components/UpdatePassword";
import ProfilePage, { validateAvatarFile } from "../components/ProfilePage";

describe("Phase 1 — Authentication & User Profile (F01, F04, F05, F06, F08)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSignUp.mockResolvedValue({ data: { user: { id: "u-1" } }, error: null });
    mockSignInWithPassword.mockResolvedValue({ data: { session: {} }, error: null });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });
    mockUpsert.mockResolvedValue({ error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { full_name: "Alice Tester", bio: "Writer", avatar_url: "" },
      error: null,
    });
    mockStorageUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReturnValue({ data: { publicUrl: "https://cdn.example/avatar.png" } });
  });

  test("F01: Auth signup validates short password and passes full_name metadata", async () => {
    const { container } = render(<Auth />);

    const nameInput = container.querySelector("#auth-fullname");
    const emailInput = container.querySelector("#auth-email") || container.querySelector('input[type="email"]');
    const passwordInput = container.querySelector("#auth-password") || container.querySelector('input[type="password"]');
    const form = container.querySelector("form");

    expect(nameInput).toBeTruthy();
    expect(emailInput).toBeTruthy();
    expect(passwordInput).toBeTruthy();

    fireEvent.change(nameInput, { target: { value: "Alice Tester" } });
    fireEvent.change(emailInput, { target: { value: "alice@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "123" } });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockSignUp).not.toHaveBeenCalled();
    });

    fireEvent.change(passwordInput, { target: { value: "strongpass1" } });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "alice@example.com",
          password: "strongpass1",
          options: expect.objectContaining({
            data: expect.objectContaining({ full_name: "Alice Tester" }),
          }),
        })
      );
    });
  });

  test("F04: UpdatePassword navigates to /login (not broken /auth)", async () => {
    const { container } = render(<UpdatePassword />);
    const inputs = container.querySelectorAll('input[type="password"]');
    expect(inputs.length).toBeGreaterThanOrEqual(1);

    inputs.forEach((inp) => {
      fireEvent.change(inp, { target: { value: "newpassword123" } });
    });

    const form = container.querySelector("form");
    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({ password: "newpassword123" });
    });

    await waitFor(
      () => {
        expect(mockNavigate).toHaveBeenCalledWith("/login");
      },
      { timeout: 3000 }
    );
  });

  test("F06: validateAvatarFile enforces MIME type and 2MB size limit", () => {
    expect(validateAvatarFile(null)).toBeTruthy();
    expect(validateAvatarFile({ type: "image/gif", size: 1000 })).toBeTruthy();
    expect(validateAvatarFile({ type: "image/png", size: 3 * 1024 * 1024 })).toBeTruthy();
    expect(validateAvatarFile({ type: "image/png", size: 500 * 1024 })).toBeNull();
    expect(validateAvatarFile({ type: "image/jpeg", size: 500 * 1024 })).toBeNull();
    expect(validateAvatarFile({ type: "image/webp", size: 500 * 1024 })).toBeNull();
  });

  test("F05 & F08: ProfilePage loads profile and verifies current password before changing password", async () => {
    const user = {
      id: "u-1",
      email: "alice@example.com",
      user_metadata: { full_name: "Alice Tester" },
    };

    render(<ProfilePage user={user} />);

    await waitFor(() => {
      expect(mockMaybeSingle).toHaveBeenCalled();
    });

    // Verify wrong current password prevents updateUser
    mockSignInWithPassword.mockResolvedValueOnce({
      data: null,
      error: { message: "Invalid login credentials" },
    });

    const currentPwdInput = screen.getByLabelText(/current password/i);
    const newPwdInput = screen.getByLabelText(/^new password/i);
    const confirmPwdInput = screen.getByLabelText(/confirm new password/i);

    fireEvent.change(currentPwdInput, { target: { value: "wrongpass" } });
    fireEvent.change(newPwdInput, { target: { value: "newsecure123" } });
    fireEvent.change(confirmPwdInput, { target: { value: "newsecure123" } });

    const passwordForm = currentPwdInput.closest("form");
    fireEvent.submit(passwordForm);

    await waitFor(() => {
      expect(mockSignInWithPassword).toHaveBeenCalledWith({
        email: "alice@example.com",
        password: "wrongpass",
      });
    });
    expect(mockUpdateUser).not.toHaveBeenCalled();

    // Verify correct current password calls updateUser
    mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
    fireEvent.change(currentPwdInput, { target: { value: "oldsecure123" } });
    fireEvent.submit(passwordForm);

    await waitFor(() => {
      expect(mockUpdateUser).toHaveBeenCalledWith({ password: "newsecure123" });
    });
  });
});
