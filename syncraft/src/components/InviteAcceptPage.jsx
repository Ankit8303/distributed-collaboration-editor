import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "./supabase_client";

export default function InviteAcceptPage({ user }) {
  const { token } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState("verifying");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let active = true;
    const acceptInvite = async () => {
      if (!token || !user?.id) return;
      setStatus("verifying");
      const { data, error } = await supabase.rpc("accept_document_invitation", {
        p_token: token,
      });

      if (!active) return;

      if (error) {
        setStatus("error");
        setErrorMsg(
          String(error.message || "").includes("accept_document_invitation")
            ? "Invitation RPC missing. Run supabase_migrations.sql in Supabase SQL Editor."
            : error.message
        );
        return;
      }

      if (!data?.ok || !data?.document_id) {
        setStatus("error");
        setErrorMsg(data?.error || "Invitation link is invalid, expired, or revoked.");
        return;
      }

      setStatus("accepted");
      navigate(`/collab/${data.document_id}`, { replace: true });
    };

    acceptInvite();
    return () => {
      active = false;
    };
  }, [token, user?.id, navigate]);

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.5rem",
        background: "var(--bg-canvas, #faf9f6)",
        color: "var(--text-primary, #0f172a)",
      }}
    >
      <div
        style={{
          maxWidth: "460px",
          width: "100%",
          background: "var(--bg-surface, #ffffff)",
          border: "1px solid var(--border-default, #e2e8f0)",
          borderRadius: "18px",
          padding: "2rem",
          textAlign: "center",
        }}
      >
        {status === "verifying" && (
          <>
            <h1 style={{ fontSize: "1.3rem", marginBottom: "0.5rem" }}>Verifying Invitation</h1>
            <p style={{ color: "var(--text-muted, #64748b)" }}>
              Checking your access permissions and opening the document...
            </p>
          </>
        )}
        {status === "error" && (
          <div role="alert">
            <h1 style={{ fontSize: "1.3rem", marginBottom: "0.5rem" }}>Invitation Unavailable</h1>
            <p style={{ color: "#dc2626", marginBottom: "1.25rem" }}>{errorMsg}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate(`/my-documents/${user?.id}`)}
            >
              Go to Workspace
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
