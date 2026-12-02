import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  CheckCircle,
  AlertCircle,
  KeyRound,
  Save,
  Trash2,
  User as UserIcon,
  Sun,
  Moon,
} from "lucide-react";
import { supabase } from "./supabase_client";
import { getInitialDarkMode, setThemeMode } from "../utils/theme";
import "./ProfilePage.css";

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export function validateAvatarFile(file) {
  if (!file) return "No file selected.";
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return "Only PNG, JPEG, or WebP images are allowed.";
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return "Profile picture must be 2 MB or smaller.";
  }
  return null;
}

function resizeImageToDataUrl(file, maxSize = 128) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext("2d");
        const scale = Math.max(maxSize / img.width, maxSize / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (maxSize - w) / 2, (maxSize - h) / 2, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => reject(new Error("Could not decode image"));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export default function ProfilePage({ user }) {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [darkMode, setDarkMode] = useState(getInitialDarkMode);
  const [fullName, setFullName] = useState(user?.user_metadata?.full_name || "");
  const [jobTitle, setJobTitle] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState(user?.user_metadata?.avatar_url || "");
  const [profileLoading, setProfileLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState({ type: "", text: "" });

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState({ type: "", text: "" });

  useEffect(() => {
    if (!user?.id) return;
    let active = true;

    const loadProfile = async () => {
      setProfileLoading(true);
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (active && !error && data) {
        setFullName(data.full_name || user?.user_metadata?.full_name || "");
        setJobTitle(data.job_title || "");
        setBio(data.bio || "");
        setAvatarUrl(data.avatar_url || user?.user_metadata?.avatar_url || "");
      }
      if (active) setProfileLoading(false);
    };

    loadProfile();
    return () => {
      active = false;
    };
  }, [user]);

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      setThemeMode(next);
      return next;
    });
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setProfileFeedback({ type: "error", text: "Display name is required." });
      return;
    }

    setSavingProfile(true);
    setProfileFeedback({ type: "", text: "" });

    try {
      const { error: authErr } = await supabase.auth.updateUser({
        data: {
          full_name: trimmedName,
          avatar_url: avatarUrl || null,
        },
      });
      if (authErr) throw authErr;

      const { error: tableErr } = await supabase.from("profiles").upsert(
        {
          id: user.id,
          email: user.email,
          full_name: trimmedName,
          job_title: jobTitle.trim(),
          bio: bio.trim(),
          avatar_url: avatarUrl || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (tableErr) {
        console.warn("profiles table upsert warning:", tableErr.message);
      }

      setProfileFeedback({ type: "success", text: "Profile updated successfully." });
    } catch (err) {
      setProfileFeedback({ type: "error", text: err.message || "Failed to update profile." });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const validationErr = validateAvatarFile(file);
    if (validationErr) {
      setProfileFeedback({ type: "error", text: validationErr });
      return;
    }

    setUploadingAvatar(true);
    setProfileFeedback({ type: "", text: "" });

    try {
      let nextUrl = "";
      const ext = file.name.split(".").pop() || "png";
      const filePath = `${user.id}/avatar-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, { upsert: true, contentType: file.type });

      if (!uploadErr) {
        const { data: pubData } = supabase.storage.from("avatars").getPublicUrl(filePath);
        nextUrl = pubData?.publicUrl || "";
      }

      if (!nextUrl) {
        nextUrl = await resizeImageToDataUrl(file, 128);
      }

      setAvatarUrl(nextUrl);
      await supabase.auth.updateUser({ data: { avatar_url: nextUrl } });
      await supabase
        .from("profiles")
        .upsert(
          {
            id: user.id,
            email: user.email,
            full_name: fullName.trim() || user.email,
            avatar_url: nextUrl,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        )
        .then(() => {})
        .catch(() => {});

      setProfileFeedback({ type: "success", text: "Profile picture updated." });
    } catch (err) {
      setProfileFeedback({ type: "error", text: err.message || "Avatar upload failed." });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarUrl("");
    await supabase.auth.updateUser({ data: { avatar_url: null } });
    await supabase
      .from("profiles")
      .update({ avatar_url: null, updated_at: new Date().toISOString() })
      .eq("id", user.id)
      .then(() => {})
      .catch(() => {});
    setProfileFeedback({ type: "success", text: "Profile picture removed." });
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordFeedback({ type: "", text: "" });

    if (!currentPassword) {
      setPasswordFeedback({ type: "error", text: "Please enter your current password." });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordFeedback({ type: "error", text: "New password must be at least 6 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: "error", text: "New passwords do not match." });
      return;
    }

    setChangingPassword(true);
    try {
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verifyErr) {
        setPasswordFeedback({ type: "error", text: "Current password is incorrect." });
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updateErr) throw updateErr;

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordFeedback({ type: "success", text: "Password changed successfully." });
    } catch (err) {
      setPasswordFeedback({ type: "error", text: err.message || "Could not change password." });
    } finally {
      setChangingPassword(false);
    }
  };

  const initials = (fullName || user?.email || "U").charAt(0).toUpperCase();

  return (
    <div className="profile-page">
      <nav className="profile-navbar" aria-label="Profile navigation">
        <button
          type="button"
          className="profile-back-btn"
          onClick={() => navigate(`/my-documents/${user.id}`)}
        >
          <ArrowLeft size={18} />
          <span>Back to Workspace</span>
        </button>

        <button
          type="button"
          className="profile-theme-btn"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          aria-pressed={darkMode}
        >
          {darkMode ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </nav>

      <main className="profile-container">
        <header className="profile-header">
          <h1>Account &amp; Profile Settings</h1>
          <p>Manage your public identity, profile avatar, and account security.</p>
        </header>

        <div className="profile-grid">
          <section className="profile-card" aria-labelledby="profile-details-heading">
            <div className="profile-card-title">
              <UserIcon size={20} aria-hidden="true" />
              <h2 id="profile-details-heading">Profile Information</h2>
            </div>

            {profileFeedback.text && (
              <div className={`profile-alert ${profileFeedback.type}`} role="status">
                {profileFeedback.type === "success" ? (
                  <CheckCircle size={17} />
                ) : (
                  <AlertCircle size={17} />
                )}
                <span>{profileFeedback.text}</span>
              </div>
            )}

            <div className="avatar-row">
              <div className="avatar-preview">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="User avatar" />
                ) : (
                  <span>{initials}</span>
                )}
              </div>

              <div className="avatar-actions">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleAvatarChange}
                  className="sr-only-input"
                  aria-label="Upload profile picture"
                />
                <button
                  type="button"
                  className="profile-btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                >
                  <Camera size={16} />
                  <span>{uploadingAvatar ? "Uploading..." : "Upload Photo"}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    className="profile-btn-ghost-danger"
                    onClick={handleRemoveAvatar}
                  >
                    <Trash2 size={16} />
                    <span>Remove</span>
                  </button>
                )}
                <small className="avatar-hint">PNG, JPG, or WebP up to 2 MB.</small>
              </div>
            </div>

            <form className="profile-form" onSubmit={handleSaveProfile}>
              <div className="profile-field">
                <label htmlFor="profile-email">Email</label>
                <input id="profile-email" type="email" value={user?.email || ""} disabled />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-fullname">Full Name</label>
                <input
                  id="profile-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your display name"
                  disabled={profileLoading || savingProfile}
                  required
                />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-job">Role / Title</label>
                <input
                  id="profile-job"
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="e.g., Full Stack Developer"
                  disabled={profileLoading || savingProfile}
                />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-bio">Bio</label>
                <textarea
                  id="profile-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="A short note about what you work on..."
                  disabled={profileLoading || savingProfile}
                />
              </div>

              <button type="submit" className="profile-btn-primary" disabled={savingProfile}>
                <Save size={16} />
                <span>{savingProfile ? "Saving..." : "Save Profile"}</span>
              </button>
            </form>
          </section>

          <section className="profile-card" aria-labelledby="security-heading">
            <div className="profile-card-title">
              <KeyRound size={20} aria-hidden="true" />
              <h2 id="security-heading">Change Password</h2>
            </div>

            {passwordFeedback.text && (
              <div className={`profile-alert ${passwordFeedback.type}`} role="status">
                {passwordFeedback.type === "success" ? (
                  <CheckCircle size={17} />
                ) : (
                  <AlertCircle size={17} />
                )}
                <span>{passwordFeedback.text}</span>
              </div>
            )}

            <form className="profile-form" onSubmit={handleChangePassword}>
              <div className="profile-field">
                <label htmlFor="current-password">Current Password</label>
                <input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  required
                />
              </div>

              <div className="profile-field">
                <label htmlFor="new-password">New Password</label>
                <input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  minLength={6}
                  required
                />
              </div>

              <div className="profile-field">
                <label htmlFor="confirm-new-password">Confirm New Password</label>
                <input
                  id="confirm-new-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  minLength={6}
                  required
                />
              </div>

              <button type="submit" className="profile-btn-primary" disabled={changingPassword}>
                <KeyRound size={16} />
                <span>{changingPassword ? "Updating..." : "Update Password"}</span>
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
