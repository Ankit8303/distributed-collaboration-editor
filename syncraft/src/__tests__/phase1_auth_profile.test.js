import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockNavigate = jest.fn();

jest.mock(
  "react-router-dom",
  () => ({
    useNavigate: () => mockNavigate,
  }),
  { virtual: true }
);

const mockUpsert = jest.fn();
const mockMaybeSingle = jest.fn();
const mockStorageUpload = jest.fn();
const mockGetPublicUrl = jest.fn();

jest.mock("../components/supabase_client", () => ({
  supabase: {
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

import ProfilePage, { validateAvatarFile } from "../components/ProfilePage";
import { getLocalUser } from "../components/local_user";

describe("Phase 1 — User Profile & Preferences (no login)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockUpsert.mockResolvedValue({ error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { full_name: "Alice Tester", email: "alice@example.com", bio: "Writer", avatar_url: "" },
      error: null,
    });
    mockStorageUpload.mockResolvedValue({ error: null });
    mockGetPublicUrl.mockReturnValue({ data: { publicUrl: "https://cdn.example/avatar.png" } });
  });

  test("F06: validateAvatarFile enforces MIME type and 2MB size limit", () => {
    expect(validateAvatarFile(null)).toBeTruthy();
    expect(validateAvatarFile({ type: "image/gif", size: 1000 })).toBeTruthy();
    expect(validateAvatarFile({ type: "image/png", size: 3 * 1024 * 1024 })).toBeTruthy();
    expect(validateAvatarFile({ type: "image/png", size: 500 * 1024 })).toBeNull();
    expect(validateAvatarFile({ type: "image/jpeg", size: 500 * 1024 })).toBeNull();
    expect(validateAvatarFile({ type: "image/webp", size: 500 * 1024 })).toBeNull();
  });

  test("F05: ProfilePage loads and saves local user profile without password fields", async () => {
    const user = {
      id: "local-user",
      email: "user@codraft.local",
      user_metadata: { full_name: "CoDraft User" },
    };

    render(<ProfilePage user={user} />);

    await waitFor(() => {
      expect(mockMaybeSingle).toHaveBeenCalled();
    });

    expect(screen.queryByLabelText(/current password/i)).toBeNull();
    expect(screen.queryByLabelText(/new password/i)).toBeNull();

    const nameInput = screen.getByLabelText(/full name/i);
    fireEvent.change(nameInput, { target: { value: "Alice Updated" } });

    fireEvent.click(screen.getByRole("button", { name: /save profile/i }));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "local-user",
          full_name: "Alice Updated",
        }),
        { onConflict: "id" }
      );
    });

    expect(getLocalUser().user_metadata.full_name).toBe("Alice Updated");
  });
});
