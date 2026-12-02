import { Routes, Route, Navigate, useParams, useSearchParams } from "react-router-dom"
import { useState, useEffect } from "react"
import { supabase } from "./components/supabase_client"

import LandingPage from "./components/LandingPage"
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

const DEFAULT_WORKSPACE_USER = {
  id: "local-user",
  email: "user@codraft.local",
  user_metadata: {
    full_name: "CoDraft User",
    avatar_url: "",
  },
}

/* ─────────────────────────────────────────────
   Wake up backend (cold start fix)
───────────────────────────────────────────── */
const wakeUpBackend = async () => {
  const apiUrl = process.env.REACT_APP_API_URL
  if (!apiUrl) return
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

  const activeUser = session?.user || DEFAULT_WORKSPACE_USER

  return (
    <Routes>
      {/* Public landing page */}
      <Route path="/" element={<LandingPage />} />

      {/* Legacy /login route redirects directly to workspace */}
      <Route
        path="/login"
        element={<PostAuthRedirect userId={activeUser.id} />}
      />

      {/* Documents list */}
      <Route
        path="/my-documents/:userId"
        element={<Documents />}
      />
      <Route
        path="/favorites"
        element={<Documents defaultTab="favorites" />}
      />
      <Route
        path="/trash"
        element={<TrashPage user={activeUser} />}
      />
      <Route
        path="/workspaces"
        element={<WorkspaceDashboard user={activeUser} />}
      />
      <Route
        path="/workspaces/:workspaceId"
        element={<WorkspaceDetailPage user={activeUser} />}
      />
      <Route
        path="/search"
        element={<SearchPage user={activeUser} />}
      />
      <Route
        path="/notifications"
        element={<NotificationsPage user={activeUser} />}
      />

      {/* Editor */}
      <Route
        path="/documents/:userId/:docId"
        element={<EditorWrapper user={activeUser} />}
      />

      {/* Direct shareable collaboration link */}
      <Route
        path="/collab/:docId"
        element={<EditorWrapper user={activeUser} />}
      />
      <Route
        path="/invite/:token"
        element={<InviteAcceptPage user={activeUser} />}
      />

      {/* Update password */}
      <Route path="/update-password" element={<UpdatePassword />} />

      {/* User profile & preferences */}
      <Route
        path="/profile"
        element={<ProfilePage user={activeUser} />}
      />
      <Route
        path="/settings"
        element={<ProfilePage user={activeUser} />}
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

function EditorWrapper({ user }) {
  const { docId } = useParams()
  if (!user) return <SyncraftLoader message="Loading Editor" />
  return <Tiptap docId={docId} user={user} />
}

export default App
