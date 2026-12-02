const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ROLES = new Set(["editor", "viewer"]);

export function validateInvitePayload(body, allowedOrigins = []) {
  const errors = {};
  const input = body && typeof body === "object" ? body : {};

  const toEmail = typeof input.toEmail === "string" ? input.toEmail.trim() : "";
  if (!toEmail || toEmail.length > 254 || !EMAIL_REGEX.test(toEmail)) {
    errors.toEmail = "Valid recipient email address is required.";
  }

  const inviterEmail =
    typeof input.inviterEmail === "string" ? input.inviterEmail.trim().slice(0, 254) : "A teammate";

  const documentTitle =
    typeof input.documentTitle === "string" && input.documentTitle.trim()
      ? input.documentTitle.trim().slice(0, 200)
      : "Untitled Document";

  const role = typeof input.role === "string" ? input.role.trim().toLowerCase() : "editor";
  if (!ALLOWED_ROLES.has(role)) {
    errors.role = "Role must be 'editor' or 'viewer'.";
  }

  const rawUrl = typeof input.collabUrl === "string" ? input.collabUrl.trim() : "";
  if (!rawUrl || rawUrl.length > 1000) {
    errors.collabUrl = "A valid collaboration URL is required.";
  } else {
    try {
      const parsed = new URL(rawUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        errors.collabUrl = "Collaboration URL must use http or https.";
      } else if (
        !parsed.pathname.startsWith("/collab/") &&
        !parsed.pathname.startsWith("/documents/") &&
        !parsed.pathname.startsWith("/invite/")
      ) {
        errors.collabUrl = "Collaboration URL path must point to a document route.";
      } else if (allowedOrigins.length > 0 && !allowedOrigins.includes(parsed.origin)) {
        errors.collabUrl = "Collaboration URL origin is not in ALLOWED_ORIGINS.";
      }
    } catch {
      errors.collabUrl = "Collaboration URL is malformed.";
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      toEmail,
      inviterEmail,
      documentTitle,
      role,
      collabUrl: rawUrl,
    },
  };
}
