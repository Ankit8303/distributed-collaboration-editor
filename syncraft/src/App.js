import { Routes, Route, Navigate, useParams, useSearchParams } from "react-router-dom"
import { useState, useEffect } from "react"
import { supabase } from "./components/supabase_client"
import { isLocalOnlyApiUrl } from "./utils/network"

import LandingPage from "./components/LandingPage"
import Login from "./components/login"
import Documents from "./components/documents"
import Tiptap from "./components/editor"
import SyncraftLoader from "./components/Loader"
import UpdatePassword from "./components/UpdatePassword"
import DemoEditor from "./components/demo_editor.jsx"
import ProfilePage from "./components/ProfilePage"
import TrashPage from "./components/TrashPage"
import InviteAcceptPage from "./components/InviteAcceptPage"
import WorkspaceDashboard from "./components/WorkspaceDashboard"
import WorkspaceDetailPage from "./components/WorkspaceDetailPage"
import SearchPage from "./components/SearchPage"
import NotificationsPage from "./components/NotificationsPage"
import PrivacyPolicy from "./components/PrivacyPolicy"
import TermsOfService from "./components/TermsOfService"
import CookiePolicy from "./components/CookiePolicy"

/* ─────────────────────────────────────────────
   Wake up backend (cold start fix)
───────────────────────────────────────────── */
const wakeUpBackend = async () => {
  const apiUrl = process.env.REACT_APP_API_URL
  if (!apiUrl || isLocalOnlyApiUrl(apiUrl)) return
  try {
    await fetch(apiUrl, {
      method: "GET",
      mode: "cors",
    })
  } catch (err) {
    console.warn("Backend wake-up skipped:", err.message)
  }
}



function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    document.body.style.visibility = "visible";
  }, []);


  useEffect(() => {
    const init = async () => {
      //  Wake backend early
      wakeUpBackend()

      //  Get initial session
      const { data: { session } } = await supabase.auth.getSession()
      setSession(session)
      setLoading(false)
    }

    init()

    //  Listen to auth changes
    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, session) => {
        setSession(session)
      })

    return () => subscription.unsubscribe()
  }, [])

  if (loading) return <SyncraftLoader message="Loading" />

  return (
    <Routes>
      {/* Public landing page */}
      <Route
        path="/"
        element={
          session
            ? <Navigate to={`/my-documents/${session.user.id}`} replace />
            : <LandingPage />
        }
      />

      {/* Login */}
      <Route
        path="/login"
        element={
          session
            ? <PostAuthRedirect userId={session.user.id} />
            : <Login />
        }
      />

      {/* Documents list (protected) */}
      <Route
        path="/my-documents/:userId"
        element={session ? <Documents /> : <Navigate to="/" replace />}
      />
      <Route
        path="/favorites"
        element={session ? <Documents defaultTab="favorites" /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/trash"
        element={session ? <TrashPage user={session.user} /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/workspaces"
        element={session ? <WorkspaceDashboard user={session.user} /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/workspaces/:workspaceId"
        element={session ? <WorkspaceDetailPage user={session.user} /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/search"
        element={session ? <SearchPage user={session.user} /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/notifications"
        element={session ? <NotificationsPage user={session.user} /> : <Navigate to="/login" replace />}
      />

      {/* Editor (protected) */}
      <Route
        path="/documents/:userId/:docId"
        element={<ProtectedEditor session={session} />}
      />

      {/* Direct shareable collaboration link */}
      <Route
        path="/collab/:docId"
        element={<ProtectedEditor session={session} />}
      />
      <Route
        path="/invite/:token"
        element={<ProtectedInviteAccept session={session} />}
      />

      {/* Update password */}
      <Route path="/update-password" element={<UpdatePassword />} />

      {/* User profile & security settings */}
      <Route
        path="/profile"
        element={session ? <ProfilePage user={session.user} /> : <Navigate to="/login" replace />}
      />
      <Route
        path="/settings"
        element={session ? <ProfilePage user={session.user} /> : <Navigate to="/login" replace />}
      />

      <Route path="/demo" element={<DemoEditor />} />

      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfService />} />
      <Route path="/cookies" element={<CookiePolicy />} />


      {/* Catch-all */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

/* ─────────────────────────────────────────────
   Editor Wrapper & Auth Redirect Helpers
───────────────────────────────────────────── */
function getSafeRedirect(redirectParam) {
  if (!redirectParam || !redirectParam.startsWith("/") || redirectParam.startsWith("//")) {
    return null
  }
  return redirectParam
}

function PostAuthRedirect({ userId }) {
  const [searchParams] = useSearchParams()
  const safeRedirect = getSafeRedirect(searchParams.get("redirect"))
  return <Navigate to={safeRedirect || `/my-documents/${userId}`} replace />
}

function ProtectedInviteAccept({ session }) {
  const { token } = useParams()
  if (!session) {
    const target = encodeURIComponent(`/invite/${token}`)
    return <Navigate to={`/login?redirect=${target}`} replace />
  }
  return <InviteAcceptPage user={session.user} />
}

function ProtectedEditor({ session }) {
  const { docId } = useParams()
  const [publicChecked, setPublicChecked] = useState(false)
  const [isPublicDoc, setIsPublicDoc] = useState(false)

  useEffect(() => {
    if (session || !docId) return
    let active = true
    const checkPublic = async () => {
      const { data } = await supabase
        .from("documents")
        .select("*")
        .eq("id", docId)
        .maybeSingle()
      if (active) {
        setIsPublicDoc(Boolean(data?.is_public))
        setPublicChecked(true)
      }
    }
    checkPublic()
    return () => {
      active = false
    }
  }, [session, docId])

  if (session) {
    return <EditorWrapper user={session.user} />
  }

  if (!publicChecked) {
    return <SyncraftLoader message="Checking document access" />
  }

  if (isPublicDoc) {
    return <Tiptap docId={docId} user={{ id: "public-guest", email: "Guest Viewer" }} isPublicGuest />
  }

  return (
    <Navigate
      to={`/login?redirect=${encodeURIComponent(`/collab/${docId}`)}`}
      replace
    />
  )
}

function EditorWrapper({ user }) {
  const { docId } = useParams()
  if (!user) return <SyncraftLoader message="Loading Editor" />
  return <Tiptap docId={docId} user={user} />
}

export default App
