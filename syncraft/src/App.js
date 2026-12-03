import { Routes, Route, Navigate, useParams } from "react-router-dom"
import { useState, useEffect } from "react"
import { getLocalUser, subscribeLocalUser } from "./components/local_user"
import { isLocalOnlyApiUrl } from "./utils/network"

import LandingPage from "./components/LandingPage"
import Documents from "./components/documents"
import Tiptap from "./components/editor"
import SyncraftLoader from "./components/Loader"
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
  const [activeUser, setActiveUser] = useState(() => getLocalUser())

  useEffect(() => {
    document.body.style.visibility = "visible"
    wakeUpBackend()
    return subscribeLocalUser((nextUser) => {
      setActiveUser(nextUser)
    })
  }, [])

  return (
    <Routes>
      {/* Public landing page */}
      <Route path="/" element={<LandingPage />} />

      {/* Documents list */}
      <Route
        path="/my-documents/:userId"
        element={<Documents user={activeUser} />}
      />
      <Route
        path="/favorites"
        element={<Documents defaultTab="favorites" user={activeUser} />}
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
        element={<EditorWrapper user={activeUser} isCollabLink={false} />}
      />

      {/* Direct shareable collaboration link */}
      <Route
        path="/collab/:docId"
        element={<EditorWrapper user={activeUser} isCollabLink={true} />}
      />
      <Route
        path="/invite/:token"
        element={<InviteAcceptPage user={activeUser} />}
      />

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

function EditorWrapper({ user, isCollabLink = false }) {
  const { docId } = useParams()
  if (!user) return <SyncraftLoader message="Loading Editor" />
  return <Tiptap docId={docId} user={user} isCollabLink={isCollabLink} />
}

export default App
