import { useEffect, useRef, useState } from "react"
import { ArrowLeft, Lock, Mail, KeyRound, User, CheckCircle, AlertCircle } from "lucide-react"
import { supabase } from "./supabase_client"
import { useNavigate, useSearchParams } from "react-router-dom"
import "./Auth.css"

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase()
}

function isUnconfirmedEmailError(error) {
  const code = String(error?.code || "").toLowerCase()
  const message = String(error?.message || "").toLowerCase()
  return code === "email_not_confirmed" || message.includes("email not confirmed")
}

function isInvalidCredentialsError(error) {
  const code = String(error?.code || "").toLowerCase()
  const message = String(error?.message || "").toLowerCase()
  return code === "invalid_credentials" || message.includes("invalid login credentials")
}

function isAlreadyRegisteredError(error) {
  const code = String(error?.code || "").toLowerCase()
  const message = String(error?.message || "").toLowerCase()
  return code === "user_already_exists" || message.includes("already registered")
}

export default function Auth() {
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState("")
  const [searchParams] = useSearchParams()
  const [mode, setMode] = useState(() =>
    searchParams.get("mode") === "signup" ? "signup" : "login"
  )
  const navigate = useNavigate()
  const redirectTimerRef = useRef(null)

  useEffect(() => {
    const queryError = searchParams.get("error_description") || searchParams.get("error")
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""))
    const hashError = hashParams.get("error_description") || hashParams.get("error")
    const callbackError = queryError || hashError
    if (callbackError) {
      setError(callbackError)
    }
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current)
      }
    }
  }, [searchParams])

  const getPostAuthTarget = (userId) => {
    const redirect = searchParams.get("redirect")
    if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
      return redirect
    }
    return `/my-documents/${userId}`
  }

  // Handle signup
  const handleSignUp = async (e) => {
    e.preventDefault()
    const trimmedName = fullName.trim()
    const normalizedEmail = normalizeEmail(email)
    if (!trimmedName) {
      setError("Please enter your full name.")
      return
    }
    if (!normalizedEmail) {
      setError("Please enter a valid email address.")
      return
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.")
      return
    }

    setLoading(true)
    setError("")
    setSuccess("")
    setPendingConfirmationEmail("")

    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
        data: {
          full_name: trimmedName,
        },
      },
    })

    if (error) {
      if (isAlreadyRegisteredError(error)) {
        setError("An account with this email already exists. Please sign in or reset your password.")
      } else {
        setError(error.message)
      }
    } else if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
      setError("An account with this email already exists. Please sign in or reset your password.")
    } else if (data?.session && data?.user) {
      // Best-effort profile seed (also backed by DB trigger when migrated)
      await supabase
        .from("profiles")
        .upsert(
          { id: data.user.id, email: data.user.email, full_name: trimmedName },
          { onConflict: "id" }
        )
        .then(() => {})
        .catch(() => {})

      setSuccess("Account created! Redirecting to your workspace...")
      redirectTimerRef.current = setTimeout(
        () => navigate(getPostAuthTarget(data.user.id)),
        1200
      )
    } else {
      setPendingConfirmationEmail(normalizedEmail)
      setMode("login")
      setSuccess(
        "Account created! Please check your email inbox (and spam folder) to confirm your account before signing in."
      )
    }
    setLoading(false)
  }

  // Handle login
  const handleLogin = async (e) => {
    e.preventDefault()
    const normalizedEmail = normalizeEmail(email)
    if (!normalizedEmail) {
      setError("Please enter your email address.")
      return
    }

    setLoading(true)
    setError("")
    setSuccess("")

    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    })

    if (error) {
      if (isUnconfirmedEmailError(error)) {
        setPendingConfirmationEmail(normalizedEmail)
        setError(
          "Your email address is not confirmed yet. Please check your inbox for the verification link, or resend it below."
        )
      } else if (isInvalidCredentialsError(error)) {
        setError(
          "Invalid email or password. If you just signed up, make sure your email is confirmed or use 'Forgot password?' to reset it."
        )
      } else {
        setError(error.message)
      }
    } else if (data?.user) {
      setPendingConfirmationEmail("")
      navigate(getPostAuthTarget(data.user.id))
    }
    setLoading(false)
  }

  // Resend signup confirmation email
  const handleResendConfirmation = async () => {
    const targetEmail = normalizeEmail(pendingConfirmationEmail || email)
    if (!targetEmail) {
      setError("Please enter your email address first.")
      return
    }

    setLoading(true)
    setError("")
    setSuccess("")

    const { error } = await supabase.auth.resend({
      type: "signup",
      email: targetEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
      },
    })

    if (error) {
      setError(error.message)
    } else {
      setSuccess("Confirmation email sent. Please check your inbox and spam folder.")
    }
    setLoading(false)
  }

  // Handle password reset
  const handleResetPassword = async () => {
    const normalizedEmail = normalizeEmail(email)
    if (!normalizedEmail) {
      setError("Please enter your email to reset your password.")
      return
    }

    setLoading(true)
    setError("")
    setSuccess("")

    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: `${window.location.origin}/update-password`,
    })

    if (error) {
      setError(error.message)
    } else {
      setSuccess("Password reset email sent. Check your inbox.")
    }

    setLoading(false)
  }

  return (
    <div className="auth-container">
      {/* Back Button */}
      <button 
        className="back-button" 
        onClick={() => navigate('/')}
        aria-label="Back to home"
      >
        <ArrowLeft size={16} />
        Back to Home
      </button>

      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-icon">
            <Lock size={28} strokeWidth={2.5} />
          </div>
          <h2>{mode === "login" ? "Welcome Back" : "Create an Account"}</h2>
          <p>{mode === "login" ? "Sign in to your account" : "Start collaborating with CoDraft"}</p>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertCircle size={18} className="alert-icon" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="alert alert-success">
            <CheckCircle size={18} className="alert-icon" />
            <span>{success}</span>
          </div>
        )}

        <form className="auth-form" onSubmit={mode === "login" ? handleLogin : handleSignUp}>
          {mode === "signup" && (
            <div className="form-group">
              <label htmlFor="auth-fullname">Full Name</label>
              <div className="input-wrapper">
                <User size={18} className="input-icon" />
                <input
                  id="auth-fullname"
                  type="text"
                  placeholder="Alex Johnson"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="auth-email">Email Address</label>
            <div className="input-wrapper">
              <Mail size={18} className="input-icon" />
              <input
                id="auth-email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="auth-password">Password</label>
            <div className="input-wrapper">
              <KeyRound size={18} className="input-icon" />
              <input
                id="auth-password"
                type="password"
                placeholder="••••••••"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>
            
            {mode === "login" && (
              <button
                type="button"
                className="link-button"
                onClick={handleResetPassword}
                disabled={loading}
              >
                Forgot password?
              </button>
            )}
          </div>

          <div className="button-group">
            <button
              disabled={loading}
              className="btn btn-primary"
              type="submit"
            >
              {loading ? <span className="spinner"></span> : mode === "login" ? "Sign In" : "Sign Up"}
            </button>

            {mode === "login" && pendingConfirmationEmail && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleResendConfirmation}
                disabled={loading}
              >
                Resend confirmation email
              </button>
            )}

            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login")
                setError("")
                setSuccess("")
                setPendingConfirmationEmail("")
              }}
              disabled={loading}
            >
              {mode === "login" ? "Need an account? Sign up" : "Already have an account? Sign in"}
            </button>
          </div>
        </form>

        <div className="auth-footer">
          Protected by enterprise-grade security
        </div>
      </div>
    </div>
  )
}