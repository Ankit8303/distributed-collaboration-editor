import { useEditor, EditorContent } from '@tiptap/react'
import Heading from '@tiptap/extension-heading'
import Bold from '@tiptap/extension-bold'
import Italic from '@tiptap/extension-italic'
import Document from '@tiptap/extension-document'
import Underline from '@tiptap/extension-underline'
import Strike from '@tiptap/extension-strike'
import Link from '@tiptap/extension-link'
import TextAlign from '@tiptap/extension-text-align'
import { BulletList, ListItem, OrderedList, TaskList, TaskItem } from '@tiptap/extension-list'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { Placeholder } from '@tiptap/extensions'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { ResizableImage } from './ResizableImage'
import { CodeBlockButton } from '@/components/tiptap-ui/code-block-button'
import CodeBlock from '@tiptap/extension-code-block'
import RenameModal from './RenameModal'
import {
  MdMenu, MdClose, MdSave, MdDownload, MdImage, MdHistory, MdUndo,
  MdRedo, MdHome, MdDarkMode, MdLightMode
} from 'react-icons/md'
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { MdFormatBold, MdFormatItalic, MdFormatUnderlined, MdFormatStrikethrough, MdCheckBox, MdLink } from 'react-icons/md'
import { AiOutlineOrderedList, AiOutlineUnorderedList } from 'react-icons/ai'
import { MdFormatAlignLeft, MdFormatAlignCenter, MdFormatAlignRight } from 'react-icons/md'
import { MdLooksOne, MdLooksTwo, MdLooks3 } from 'react-icons/md'
import { VscSaveAll } from "react-icons/vsc";
import { FaFilePdf, FaFileWord } from 'react-icons/fa'
import './editor.css'
import { FontFamily } from './FontFamily'
import InviteCollaborator from './InviteCollaborator'
import Collaborators from './collaborators'
import NotificationBell from './NotificationBell'
import SlashCommandMenu from './SlashCommandMenu'
import MentionMenu from './MentionMenu'
import FloatingBubbleMenu from './FloatingBubbleMenu'
import EditorStatusBar from './EditorStatusBar'
import CommentsPanel from './CommentsPanel'
import ActivityFeedPanel from './ActivityFeedPanel'
import PeerChatPanel, { isOwnChatMessage } from './PeerChatPanel'
import DocumentOutline from './DocumentOutline'
import FindReplaceBar from './FindReplaceBar'
import { MessageSquare, MessageCircle, Activity, FileCode, Search, ListTree } from 'lucide-react'
import { resolvePeerCursorPos, scrollEditorToPos } from '../utils/followCursor'
import { getTemplateById } from '../utils/templates'
import { htmlToMarkdown, validateEditorImageFile } from '../utils/exportMarkdown'
import { logDocumentActivity } from '../utils/activity'
import {
  dispatchMentionNotifications,
  filterMentionCandidates,
  mergeMentionCandidates,
  parseActiveMention,
} from '../utils/mentions'
import { getInitialDarkMode, setThemeMode } from '../utils/theme'
import { useNavigate, useSearchParams } from "react-router-dom"
import { supabase } from "./supabase_client"
import {
  generateCollaboratorIdentity,
  getTabCollaboratorIdentity,
  pickColorFromString,
  updateLocalUser,
  updateTabCollaboratorIdentity,
} from "./local_user"
import { saveAs } from "file-saver"
import htmlDocx from "html-docx-js/dist/html-docx"
import jsPDF from "jspdf"
import Collaboration from '@tiptap/extension-collaboration'
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'
import {
  SupabaseYjsProvider,
  uint8ToBase64,
  DB_LOAD_ORIGIN,
  REMOTE_ORIGIN,
} from './supabase_yjs_provider'
import { shouldUseHocuspocusWs } from '../utils/network'
import SyncraftLoader from './Loader'
import { TableKit } from '@tiptap/extension-table'
import { IndexeddbPersistence } from "y-indexeddb";
import SaveVersionModal from './SaveVersionModal';
import TableMenuDropdown from './TableMenuDropdown'
import VersionHistoryModal, { shouldCreateAutoSnapshot } from "./VersionHistoryModal";
import AlertToast from './AlertToast'
import './AlertToast.css'

const Tiptap = ({ docId, user, isPublicGuest = false, isCollabLink = false }) => {
  const renderCountRef = useRef(0)
  renderCountRef.current++
  console.log("🌀 Tiptap render count:", renderCountRef.current, "for docId:", docId, "user:", user?.email)

  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [collaboratorIdentity, setCollaboratorIdentity] = useState(() =>
    getTabCollaboratorIdentity({ user, docId, isCollabLink })
  )
  const [showDownloadMenu, setShowDownloadMenu] = useState(false)
  const [showRenameModal, setShowRenameModal] = useState(false)
  const [currentTitle, setCurrentTitle] = useState("")
  const [userRole, setUserRole] = useState(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [versions, setVersions] = useState([])
  const [isLoadingVersions, setIsLoadingVersions] = useState(false)
  const [showSaveVersionModal, setShowSaveVersionModal] = useState(false);
  const [showComments, setShowComments] = useState(() => searchParams.get("comments") === "open");
  const [showActivity, setShowActivity] = useState(false);
  const [showPeerChat, setShowPeerChat] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [followedPeer, setFollowedPeer] = useState(null);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [focusReplaceInput, setFocusReplaceInput] = useState(false);
  const [openCommentsCount, setOpenCommentsCount] = useState(0);
  const [saveStatus, setSaveStatus] = useState("idle");
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [currentFont, setCurrentFont] = useState('default')
  const [alerts, setAlerts] = useState([])

  // Helper function to show alerts
  const showAlert = (message, type = "success", duration = 3000) => {
    const id = Date.now()
    setAlerts(prev => [...prev, { id, message, type, duration }])
  }

  // Function to remove an alert
  const removeAlert = (id) => {
    setAlerts(prev => prev.filter(alert => alert.id !== id))
  }


  // ✅ NEW STATE VARIABLES FOR BETTER RECONNECTION HANDLING
  const [isInitialLoad, setIsInitialLoad] = useState(true)
  const [isReconnecting, setIsReconnecting] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState("connecting")
  const [darkMode, setDarkMode] = useState(getInitialDarkMode)
  const [showImageModal, setShowImageModal] = useState(false)
  const [imageUrlInput, setImageUrlInput] = useState("")
  const [uploadingImage, setUploadingImage] = useState(false)
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [linkUrlInput, setLinkUrlInput] = useState("")
  const [showLeaveModal, setShowLeaveModal] = useState(false)
  const [docStats, setDocStats] = useState({ words: 0, chars: 0 })
  const [bubbleMenuPos, setBubbleMenuPos] = useState(null)
  const [slashMenu, setSlashMenu] = useState(null)
  const [mentionMenu, setMentionMenu] = useState(null)
  const [workspaceId, setWorkspaceId] = useState(null)
  const [dbCollaborators, setDbCollaborators] = useState([])
  const [workspaceMembers, setWorkspaceMembers] = useState([])
  const [awarenessStatesTick, setAwarenessStatesTick] = useState(0)
  const [toolbarHeight, setToolbarHeight] = useState(64)
  const toolbarRef = useRef(null)
  const lastSavedTitleRef = useRef("")
  const lastAutoSnapshotTextRef = useRef("")
  const isProgrammaticScrollRef = useRef(0)
  const lastFollowedPosRef = useRef(null)
  const seenChatCountRef = useRef(null)
  const autoSaveTimerRef = useRef(null)
  const autoSaveRetryTimerRef = useRef(null)
  const pendingDirtyRef = useRef(false)
  const saveInFlightRef = useRef(false)
  const showPeerChatRef = useRef(false)
  const saveDocActionRef = useRef(null)
  const flushAutoSaveRef = useRef(null)

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev
      setThemeMode(next)
      return next
    })
  }

  useEffect(() => {
    if (!showImageModal && !showLeaveModal) return
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        setShowImageModal(false)
        setShowLeaveModal(false)
      }
    }
    window.addEventListener("keydown", handleEsc)
    return () => window.removeEventListener("keydown", handleEsc)
  }, [showImageModal, showLeaveModal])

  // Ctrl+F / Ctrl+H (Find & Replace) and Ctrl+S (Immediate Save) keyboard shortcuts
  useEffect(() => {
    const handleGlobalShortcuts = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = String(e.key || "").toLowerCase()
        if (key === "f") {
          e.preventDefault()
          setFocusReplaceInput(false)
          setShowFindReplace(true)
        } else if (key === "h") {
          e.preventDefault()
          setFocusReplaceInput(true)
          setShowFindReplace(true)
        } else if (key === "s") {
          e.preventDefault()
          if (typeof saveDocActionRef.current === "function") {
            saveDocActionRef.current()
          }
        }
      }
    }
    window.addEventListener("keydown", handleGlobalShortcuts)
    return () => window.removeEventListener("keydown", handleGlobalShortcuts)
  }, [])

  // ✅ Use refs to ensure provider is created only once per docId
  const providerRef = useRef(null)
  const indexedDbRef = useRef(null)
  const ydocRef = useRef(null)
  const currentDocIdRef = useRef(null)
  const canPersistRef = useRef(false)
  const [providerSynced, setProviderSynced] = useState(false)

  useEffect(() => {
    canPersistRef.current = !isPublicGuest && (userRole === "owner" || userRole === "editor")
  }, [userRole, isPublicGuest])

  // ✅ Create provider only once per docId using refs
  if (currentDocIdRef.current !== docId) {
    console.log("🌐 Creating NEW provider for:", docId)

    // Cleanup old provider if docId changed
    if (providerRef.current) {
      console.log("🧹 Cleaning up old provider")
      providerRef.current.disconnect()
      providerRef.current.destroy()
    }
    if (ydocRef.current) {
      ydocRef.current.destroy()
    }

    currentDocIdRef.current = docId
    ydocRef.current = new Y.Doc()

    // ✅ Persist Y.Doc to IndexedDB for offline support
    if (typeof window !== "undefined") {
      const persistence = new IndexeddbPersistence(docId, ydocRef.current)
      indexedDbRef.current = persistence

      persistence.on("synced", () => {
        console.log("💾 IndexedDB loaded for doc:", docId)
      })
    }

    const WS_URL = process.env.REACT_APP_WS_URL || "ws://localhost:1234"

    if (shouldUseHocuspocusWs(WS_URL)) {
      providerRef.current = new HocuspocusProvider({
        url: WS_URL,
        name: docId,
        document: ydocRef.current,
        preserveConnection: true,
        maxReconnectTimeout: 2000,
        onConnect: () => {
          setConnectionStatus("connected")
          setIsReconnecting(false)
        },
        onAuthenticated: () => {
          setConnectionStatus("connected")
          setIsReconnecting(false)
        },
        onStatus: ({ status }) => {
          console.log('Connection status:', status)
          setConnectionStatus(status)
          if (status === 'connecting') {
            setIsReconnecting(true)
          } else if (status === 'connected' || status === 'disconnected') {
            setIsReconnecting(false)
          }
        },
        onSynced: (payload) => {
          const synced = typeof payload === "boolean" ? payload : Boolean(payload?.state ?? true)
          setConnectionStatus("connected")
          setProviderSynced(synced)
          setIsReconnecting(false)
          setIsInitialLoad(false)
        },
        onDisconnect: () => {
          setConnectionStatus("disconnected")
          setIsReconnecting(false)
          console.log('Disconnected - will auto-reconnect')
        }
      })
    } else {
      providerRef.current = new SupabaseYjsProvider({
        supabase,
        name: docId,
        document: ydocRef.current,
        canPersist: () => false,
        onStatus: ({ status }) => {
          setConnectionStatus(status)
          if (status === 'connecting') {
            setIsReconnecting(true)
          } else if (status === 'connected' || status === 'disconnected') {
            setIsReconnecting(false)
          }
        },
        onConnect: () => {
          setConnectionStatus("connected")
          setIsReconnecting(false)
        },
        onSynced: (payload) => {
          const synced = typeof payload === "boolean" ? payload : Boolean(payload?.state ?? true)
          setConnectionStatus("connected")
          setProviderSynced(synced)
          setIsReconnecting(false)
          setIsInitialLoad(false)
        },
        onDisconnect: () => {
          setConnectionStatus("disconnected")
          setIsReconnecting(false)
        }
      })
    }

    setProviderSynced(false)
  }

  const ydoc = ydocRef.current
  const provider = providerRef.current


  // ✅ Wait for provider to sync before initializing editor
  useEffect(() => {
    if (!provider) return

    const handleSync = (payload) => {
      const synced = typeof payload === "boolean" ? payload : Boolean(payload?.state ?? true)
      console.log("🔄 Provider synced:", synced)
      setProviderSynced(synced)

      // ✅ Mark initial load as complete
      if (synced && isInitialLoad) {
        setIsInitialLoad(false)
      }

      // ✅ Clear reconnecting state
      if (synced) {
        setConnectionStatus("connected")
        setIsReconnecting(false)
      }
    }

    const handleWsStatus = ({ status }) => {
      setConnectionStatus(status)
      if (status === 'connecting') {
        setIsReconnecting(true)
      } else if (status === 'connected' || status === 'disconnected') {
        setIsReconnecting(false)
      }
    }

    const wsProvider = provider.configuration?.websocketProvider
    wsProvider?.on?.('status', handleWsStatus)
    provider.on('status', handleWsStatus)
    provider.on('synced', handleSync)

    // Check if already connected / synced
    const currentWsStatus = wsProvider?.status || provider.status
    if (currentWsStatus === 'connected') {
      setConnectionStatus("connected")
      setIsReconnecting(false)
    } else if (currentWsStatus === 'disconnected') {
      setConnectionStatus("disconnected")
      setIsReconnecting(false)
    }
    if (provider.isSynced) {
      setProviderSynced(true)
      setIsInitialLoad(false)
    }

    // Fallback so the editor still opens locally if the WebSocket server is offline
    const syncFallbackTimer = setTimeout(() => {
      setProviderSynced(true)
      setIsInitialLoad(false)
    }, 1500)

    return () => {
      clearTimeout(syncFallbackTimer)
      wsProvider?.off?.('status', handleWsStatus)
      provider.off('status', handleWsStatus)
      provider.off('synced', handleSync)
    }
  }, [provider, isInitialLoad])

  // ✅ Cleanup only on component unmount
  useEffect(() => {
    return () => {
      console.log("🧹 Component unmounting - cleaning up provider")
      if (providerRef.current) {
        providerRef.current.disconnect()
        providerRef.current.destroy()
        providerRef.current = null
      }
      if (ydocRef.current) {
        ydocRef.current.destroy()
        ydocRef.current = null
      }


      currentDocIdRef.current = null
    }
  }, [])

  // Load content from Supabase only after provider is synced
  useEffect(() => {
    if (!providerSynced) return

    const loadContent = async () => {
      const { data, error } = await supabase
        .from("documents")
        .select("title, content, workspace_id")
        .eq("id", docId)
        .single()

      if (error) {
        console.error("Error loading content:", error)
        return
      }

      if (data?.workspace_id) {
        setWorkspaceId(data.workspace_id)
      }

      if (data?.title) {
        setCurrentTitle(data.title)
        lastSavedTitleRef.current = data.title
        const metaMap = ydoc.getMap("codraft-meta")
        if (!metaMap.get("title")) {
          metaMap.set("title", data.title)
        }
      }

      if (data?.content) {
        try {
          const binaryString = atob(data.content)
          const update = new Uint8Array(binaryString.length)
          for (let i = 0; i < binaryString.length; i++) {
            update[i] = binaryString.charCodeAt(i)
          }
          Y.applyUpdate(ydoc, update, DB_LOAD_ORIGIN)
          console.log("Loaded saved content into Y.Doc")

        } catch (err) {
          console.error("Error decoding Y.Doc:", err)
        }
      }
    }
    loadContent()
  }, [docId, ydoc, providerSynced])

  // Record recently viewed document (F16) & apply pending template when doc is empty (F15)
  useEffect(() => {
    if (!docId || !user?.id || user.id === "public-guest") return
    const nowIso = new Date().toISOString()

    try {
      const storageKey = `codraft-recent-${user.id}`
      const existing = JSON.parse(localStorage.getItem(storageKey) || "{}")
      existing[docId] = nowIso
      localStorage.setItem(storageKey, JSON.stringify(existing))
    } catch {
      // ignore storage quota errors
    }

    supabase
      .from("document_views")
      .upsert(
        { user_id: user.id, document_id: docId, last_opened_at: nowIso },
        { onConflict: "user_id,document_id" }
      )
      .then(() => {})
      .catch(() => {})

    supabase
      .from("documents")
      .update({ last_opened_at: nowIso })
      .eq("id", docId)
      .then(() => {})
      .catch(() => {})
  }, [docId, user?.id])

  // Sync shared document metadata (title, public view-only flag, revoked invite IDs) over Yjs
  useEffect(() => {
    if (!ydoc || !docId) return
    const metaMap = ydoc.getMap("codraft-meta")

    const applyMeta = () => {
      const remoteTitle = metaMap.get("title")
      if (typeof remoteTitle === "string" && remoteTitle.trim()) {
        setCurrentTitle((prev) => (prev === remoteTitle ? prev : remoteTitle))
        lastSavedTitleRef.current = remoteTitle
      }

      let inviteGrant = null
      try {
        const rawGrant = sessionStorage.getItem(`codraft-invite-grant-${docId}`)
        inviteGrant = rawGrant ? JSON.parse(rawGrant) : null
      } catch {
        inviteGrant = null
      }

      const revokedIds = metaMap.get("revokedInviteIds")
      if (inviteGrant?.tokenId && Array.isArray(revokedIds) && revokedIds.includes(inviteGrant.tokenId)) {
        setUserRole("viewer")
        showAlert("This invite link was revoked by the document owner.", "error", 5000)
        return
      }

      const isPublicViewOnly = metaMap.get("isPublicViewOnly")
      const modeParam = searchParams.get("mode")
      const roleParam = searchParams.get("role")
      if (isPublicViewOnly === true && inviteGrant?.role !== "editor" && roleParam !== "editor") {
        setUserRole((prev) => (prev === "owner" ? prev : "viewer"))
      } else if (
        isPublicViewOnly === false &&
        modeParam !== "view" &&
        roleParam !== "viewer" &&
        inviteGrant?.role !== "viewer"
      ) {
        setUserRole((prev) => (prev === "viewer" ? "editor" : prev))
      }
    }

    applyMeta()
    metaMap.observe(applyMeta)
    return () => {
      metaMap.unobserve(applyMeta)
    }
  }, [ydoc, docId, searchParams])

  // Fetch user role
  useEffect(() => {
    const fetchUserRole = async () => {
      const modeParam = searchParams.get("mode")
      const roleParam = searchParams.get("role")

      if (isPublicGuest || user?.id === "public-guest" || modeParam === "view" || roleParam === "viewer") {
        setUserRole("viewer")
        return
      }
      if (!user?.id || !docId) return
      console.log("Fetching role for user:", user.id, "and doc:", docId)

      let inviteGrant = null
      try {
        const rawGrant = sessionStorage.getItem(`codraft-invite-grant-${docId}`)
        inviteGrant = rawGrant ? JSON.parse(rawGrant) : null
      } catch {
        inviteGrant = null
      }

      const { data: docData, error: docError } = await supabase
        .from("documents")
        .select("owner_id, is_public")
        .eq("id", docId)
        .maybeSingle()

      if (docError) {
        console.error("Error fetching document owner:", docError)
        return
      }

      if (docData?.owner_id === user.id) {
        setUserRole("owner")
        if (ydoc && typeof docData.is_public === "boolean") {
          ydoc.getMap("codraft-meta").set("isPublicViewOnly", docData.is_public)
        }
        return
      }

      if (inviteGrant?.role === "viewer" || inviteGrant?.role === "editor") {
        setUserRole(inviteGrant.role)
        return
      }

      if (roleParam === "editor") {
        setUserRole("editor")
        return
      }

      const { data: collabData, error: collabError } = await supabase
        .from("collaborators")
        .select("role")
        .eq("document_id", docId)
        .eq("user_id", user.id)
        .single()

      if (collabError && collabError.code !== "PGRST116") {
        console.error("Error fetching collaborator role:", collabError)
        return
      }

      const metaPublic = ydoc?.getMap("codraft-meta")?.get("isPublicViewOnly")
      if (collabData?.role === "editor") {
        setUserRole("editor")
      } else if (collabData?.role === "viewer" || docData?.is_public || metaPublic === true) {
        setUserRole("viewer")
      } else {
        setUserRole("editor")
      }
    }

    fetchUserRole()
  }, [docId, user?.id, isPublicGuest, searchParams, ydoc])

  console.log("User Role:", userRole)

  const isOwner = userRole === "owner"
  const isEditor = userRole === "editor"
  const isViewer = userRole === "viewer"

  useEffect(() => {
    setCollaboratorIdentity(getTabCollaboratorIdentity({ user, docId, isCollabLink }))
  }, [docId, isCollabLink, user])

  // ✅ Memoize user info to prevent extensions from recreating
  const userInfo = useMemo(() => ({
    name: collaboratorIdentity.name || "Collaborator",
    color: collaboratorIdentity.color || "#0f766e",
  }), [collaboratorIdentity.name, collaboratorIdentity.color])

  // Ensure every connected peer has a unique collaborator name (auto-resolve collisions)
  useEffect(() => {
    if (!provider?.awareness) return

    provider.awareness.setLocalStateField("user", userInfo)

    const resolveNameCollision = () => {
      const localClientId = provider.awareness.clientID
      const entries = Array.from(provider.awareness.getStates().entries())
      const currentNameLower = userInfo.name.trim().toLowerCase()
      const collidingPeer = entries.find(
        ([clientId, state]) =>
          clientId !== localClientId &&
          state?.user?.name &&
          state.user.name.trim().toLowerCase() === currentNameLower
      )

      if (collidingPeer && localClientId > collidingPeer[0]) {
        const activeNames = entries
          .map(([, state]) => state?.user?.name)
          .filter(Boolean)
        const nextIdentity = generateCollaboratorIdentity(activeNames)
        updateTabCollaboratorIdentity(docId, nextIdentity)
        setCollaboratorIdentity((prev) => ({
          ...nextIdentity,
          tabId: prev?.tabId,
        }))
      }
    }

    resolveNameCollision()
    provider.awareness.on("change", resolveNameCollision)
    return () => {
      provider.awareness.off("change", resolveNameCollision)
    }
  }, [provider, userInfo, docId])

  // Open comments automatically when navigating from a notification
  useEffect(() => {
    if (searchParams.get("comments") === "open") {
      setShowComments(true)
      setShowActivity(false)
      setShowPeerChat(false)
    }
    const handleOpenCommentsEvent = (evt) => {
      if (!evt?.detail?.documentId || evt.detail.documentId === docId) {
        setShowComments(true)
        setShowActivity(false)
        setShowPeerChat(false)
      }
    }
    window.addEventListener("codraft-open-comments", handleOpenCommentsEvent)
    return () => {
      window.removeEventListener("codraft-open-comments", handleOpenCommentsEvent)
    }
  }, [searchParams, docId])

  // Always hydrate local comments, activities, and versions into Yjs and persist incoming peer comments
  useEffect(() => {
    if (!ydoc || !docId) return
    const commentsMap = ydoc.getMap("codraft-comments")
    const activitiesMap = ydoc.getMap("codraft-activities")
    const versionsMap = ydoc.getMap("codraft-versions")

    let active = true
    const hydrateFromDb = async () => {
      try {
        const [{ data: cRows }, { data: aRows }, { data: vRows }] = await Promise.all([
          supabase.from("document_comments").select("*").eq("document_id", docId),
          supabase.from("document_activities").select("*").eq("document_id", docId),
          supabase.from("document_versions").select("*").eq("doc_id", docId),
        ])
        if (!active) return

        ydoc.transact(() => {
          ;(cRows || []).forEach((row) => {
            if (row?.id && !commentsMap.has(row.id)) commentsMap.set(row.id, row)
          })
          ;(aRows || []).forEach((row) => {
            if (row?.id && !activitiesMap.has(row.id)) activitiesMap.set(row.id, row)
          })
          ;(vRows || []).forEach((row) => {
            if (row?.id && !versionsMap.has(row.id)) versionsMap.set(row.id, row)
          })
        }, DB_LOAD_ORIGIN)
      } catch {
        // ignore hydration errors
      }
    }

    const syncCommentsState = () => {
      let openCount = 0
      commentsMap.forEach((item, key) => {
        if (!item) return
        const id = item.id || key
        if (!item.parent_id && !item.resolved_at) {
          openCount += 1
        }
        supabase
          .from("document_comments")
          .upsert({ ...item, id }, { onConflict: "id" })
          .then(() => {})
          .catch(() => {})
      })
      setOpenCommentsCount(openCount)
    }

    hydrateFromDb().then(() => {
      if (active) syncCommentsState()
    })
    commentsMap.observe(syncCommentsState)
    return () => {
      active = false
      commentsMap.unobserve(syncCommentsState)
    }
  }, [ydoc, docId])

  // Receive real-time comment, @mention, and reply notifications broadcast over Yjs
  const seenNotifIdsRef = useRef(new Set())
  useEffect(() => {
    if (!ydoc || !user?.id || isPublicGuest) return
    const notifMap = ydoc.getMap("codraft-notifications")

    const handleNotifs = () => {
      const myNameLower = String(collaboratorIdentity.name || "").trim().toLowerCase()
      notifMap.forEach((item, key) => {
        if (!item) return
        const id = item.id || key
        if (seenNotifIdsRef.current.has(id)) return

        const targetLower = String(item.target_name || "").trim().toLowerCase()
        const senderLower = String(item.sender_email || "").trim().toLowerCase()
        const excluded = Array.isArray(item.exclude_targets)
          ? item.exclude_targets.map((t) => String(t || "").trim().toLowerCase())
          : []
        const isBroadcast =
          targetLower === "*" && senderLower !== myNameLower && !excluded.includes(myNameLower)
        const isDirect = Boolean(targetLower && myNameLower && targetLower === myNameLower)
        if ((!isBroadcast && !isDirect) || senderLower === myNameLower) return

        seenNotifIdsRef.current.add(id)
        supabase
          .from("notifications")
          .upsert(
            {
              id,
              recipient_id: user.id,
              sender_id: item.sender_id || null,
              sender_email: item.sender_email || "Collaborator",
              document_id: item.document_id || docId,
              document_title: item.document_title || currentTitle || "Untitled Document",
              role: item.role || "collaborator",
              event_type: item.event_type || "mention",
              message: item.message || "",
              link: item.link || `/collab/${docId}`,
              is_read: false,
              created_at: item.created_at || new Date().toISOString(),
            },
            { onConflict: "id" }
          )
          .then(() => {})
          .catch(() => {})
      })
    }

    handleNotifs()
    notifMap.observe(handleNotifs)
    return () => {
      notifMap.unobserve(handleNotifs)
    }
  }, [ydoc, user?.id, isPublicGuest, collaboratorIdentity.name, docId, currentTitle])

  // ✅ Memoize extensions - will only recreate if dependencies change
  const extensions = useMemo(() => {
    console.log("📦 Creating extensions array")
    return [
      Document,
      Paragraph,
      FontFamily,
      Text,
      BulletList,
      ListItem,
      OrderedList,
      TaskList,
      TaskItem.configure({ nested: true }),
      Heading.configure({
        levels: [1, 2, 3],
      }),
      TableKit.configure({
        resizable: true,
      }),
      Bold,
      Italic,
      Underline,
      Strike,
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
      }),
      ResizableImage,
      Collaboration.configure({
        document: ydoc,
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      CodeBlock.configure({ HTMLAttributes: { class: 'my-code-block' } }),
      CollaborationCaret.configure({
        provider: provider,
        user: userInfo,
      }),
      Placeholder.configure({
        placeholder: 'Write something… It will be shared with everyone else looking at this document.',
      }),
    ]
  }, [ydoc, provider, userInfo])

  // ✅ Create editor with dependency array - only after provider is synced
  const editor = useEditor({
    extensions,
    editable: userRole !== "viewer",
  }, [extensions, providerSynced])

  // Update editability and word/character count when editor updates
  useEffect(() => {
    if (editor && userRole !== null) {
      editor.setEditable(userRole !== "viewer")
    }
  }, [editor, userRole])

  // Apply pending starter template once provider is synced and document is blank
  useEffect(() => {
    if (!editor || !providerSynced || !ydoc || !docId) return
    const pendingKey = `codraft-pending-template-${docId}`
    const pendingTplId = localStorage.getItem(pendingKey)
    if (!pendingTplId) return

    const fragment = ydoc.getXmlFragment("default")
    if (fragment.length === 0 && !editor.getText().trim()) {
      const tpl = getTemplateById(pendingTplId)
      if (tpl?.html) {
        editor.commands.setContent(tpl.html)
      }
    }
    localStorage.removeItem(pendingKey)
  }, [editor, providerSynced, ydoc, docId])

  // F50: Periodic automatic snapshots when meaningful content changed
  useEffect(() => {
    if (!editor || !providerSynced || !ydoc || !docId) return
    if (isPublicGuest || (userRole !== "owner" && userRole !== "editor")) return

    lastAutoSnapshotTextRef.current = editor.getText().trim()
    const intervalId = setInterval(() => {
      const currentText = editor.getText()
      if (shouldCreateAutoSnapshot(lastAutoSnapshotTextRef.current, currentText)) {
        lastAutoSnapshotTextRef.current = currentText.trim()
        saveSnapshot(docId, ydoc, {
          isAutoSave: true,
          versionName: "Auto snapshot",
          userId: user?.id || null,
          authorEmail: user?.email || null,
        })
      }
    }, 60000)

    return () => clearInterval(intervalId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, providerSynced, ydoc, docId, userRole, isPublicGuest])

  useEffect(() => {
    if (!editor) return
    const updateStats = () => {
      const text = editor.getText().trim()
      const words = text ? text.split(/\s+/).length : 0
      setDocStats({ words, chars: text.length })
    }
    const updateFloatingMenus = () => {
      if (!editor.isEditable) {
        setBubbleMenuPos(null)
        setSlashMenu(null)
        setMentionMenu(null)
        return
      }
      const { from, to, empty, $from } = editor.state.selection
      if (!empty && to > from) {
        try {
          const start = editor.view.coordsAtPos(from)
          const end = editor.view.coordsAtPos(to)
          setBubbleMenuPos({
            top: Math.max(56, Math.min(start.top, end.top) - 48),
            left: (start.left + end.left) / 2,
          })
        } catch {
          setBubbleMenuPos(null)
        }
      } else {
        setBubbleMenuPos(null)
      }

      if (empty) {
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0")
        const match = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9]*)$/)
        if (match) {
          try {
            const coords = editor.view.coordsAtPos(from)
            const query = match[1].toLowerCase()
            const rangeStart = from - match[1].length - 1
            setSlashMenu({
              top: coords.bottom + 8,
              left: Math.min(coords.left, window.innerWidth - 260),
              query,
              from: rangeStart,
              to: from,
            })
            setMentionMenu(null)
          } catch {
            setSlashMenu(null)
          }
        } else {
          setSlashMenu(null)
          const activeMention = parseActiveMention(textBefore)
          if (activeMention) {
            try {
              const coords = editor.view.coordsAtPos(from)
              setMentionMenu({
                top: coords.bottom + 8,
                left: Math.min(coords.left, window.innerWidth - 260),
                query: activeMention.query,
                from: from - activeMention.rawLength,
                to: from,
              })
            } catch {
              setMentionMenu(null)
            }
          } else {
            setMentionMenu(null)
          }
        }
      } else {
        setSlashMenu(null)
        setMentionMenu(null)
      }
    }

    updateStats()
    editor.on("update", updateStats)
    editor.on("update", updateFloatingMenus)
    editor.on("selectionUpdate", updateFloatingMenus)
    return () => {
      editor.off("update", updateStats)
      editor.off("update", updateFloatingMenus)
      editor.off("selectionUpdate", updateFloatingMenus)
    }
  }, [editor])

  // Broadcast live local typing indicator over Yjs awareness (F22)
  useEffect(() => {
    if (!editor || !provider?.awareness) return
    let idleTimer = null

    const handleLocalUpdate = ({ transaction }) => {
      if (transaction?.getMeta && transaction.getMeta("y-sync$")) return
      if (!editor.isEditable) return

      provider.awareness.setLocalStateField("typing", {
        isTyping: true,
        lastTypedAt: Date.now(),
      })

      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        provider.awareness.setLocalStateField("typing", {
          isTyping: false,
          lastTypedAt: Date.now(),
        })
      }, 2200)
    }

    editor.on("update", handleLocalUpdate)
    return () => {
      if (idleTimer) clearTimeout(idleTimer)
      editor.off("update", handleLocalUpdate)
      provider.awareness.setLocalStateField("typing", { isTyping: false })
    }
  }, [editor, provider])

  // Unified debounced cloud + local DB Auto-Save across Hocuspocus and Supabase providers
  useEffect(() => {
    if (!ydoc || !docId) return
    pendingDirtyRef.current = false
    setSaveStatus("idle")

    const handleDocMutation = (_update, origin) => {
      if (!canPersistRef.current) return
      if (
        origin === REMOTE_ORIGIN ||
        origin === DB_LOAD_ORIGIN ||
        origin === providerRef.current ||
        origin === indexedDbRef.current
      ) {
        return
      }
      pendingDirtyRef.current = true
      setSaveStatus("dirty")
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = setTimeout(() => {
        if (typeof flushAutoSaveRef.current === "function") {
          flushAutoSaveRef.current()
        }
      }, 2500)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && pendingDirtyRef.current) {
        if (typeof flushAutoSaveRef.current === "function") {
          flushAutoSaveRef.current()
        }
      }
    }

    ydoc.on("update", handleDocMutation)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      ydoc.off("update", handleDocMutation)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
      if (autoSaveRetryTimerRef.current) clearTimeout(autoSaveRetryTimerRef.current)
    }
  }, [ydoc, docId])

  // Keep side panels aligned directly below the sticky toolbar regardless of wrapping
  useEffect(() => {
    const el = toolbarRef.current
    if (!el || typeof window === "undefined") return

    const syncHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height || el.offsetHeight || 64)
      if (next > 0) {
        setToolbarHeight((prev) => (prev === next ? prev : next))
      }
    }

    syncHeight()
    let observer = null
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(syncHeight)
      observer.observe(el)
    }
    window.addEventListener("resize", syncHeight)
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", syncHeight)
    }
  }, [isInitialLoad, userRole])

  // Track unread Peer Chat messages while chat drawer is closed
  useEffect(() => {
    showPeerChatRef.current = showPeerChat
    if (!ydoc) return
    const chatArray = ydoc.getArray("codraft-peer-chat")
    if (showPeerChat) {
      seenChatCountRef.current = chatArray.length
      setUnreadChatCount(0)
    }
  }, [showPeerChat, ydoc])

  useEffect(() => {
    if (!ydoc || !docId) return
    const chatArray = ydoc.getArray("codraft-peer-chat")
    seenChatCountRef.current = chatArray.length

    const handleChatUpdate = (event) => {
      const total = chatArray.length
      if (showPeerChatRef.current || event?.transaction?.origin === DB_LOAD_ORIGIN) {
        seenChatCountRef.current = total
        if (showPeerChatRef.current) setUnreadChatCount(0)
        return
      }
      const prevSeen = seenChatCountRef.current ?? total
      if (total > prevSeen) {
        const myId = user?.id || "local-user"
        const myTabId = collaboratorIdentity?.tabId || null
        const allItems = chatArray.toArray()
        const newForeign = allItems
          .slice(prevSeen)
          .filter((item) => item && !isOwnChatMessage(item, myId, myTabId)).length
        if (newForeign > 0) {
          setUnreadChatCount((c) => c + newForeign)
        }
        seenChatCountRef.current = total
      } else if (total < prevSeen) {
        seenChatCountRef.current = total
      }
    }

    chatArray.observe(handleChatUpdate)
    return () => {
      chatArray.unobserve(handleChatUpdate)
    }
  }, [ydoc, docId, user?.id, collaboratorIdentity?.tabId])

  // Follow-Peer Cursor: track followed collaborator cursor & exit on manual scroll/edit
  const handleToggleFollowPeer = useCallback(
    (peer) => {
      if (!peer || peer.clientId == null) return
      if (followedPeer?.clientId === peer.clientId) {
        setFollowedPeer(null)
        return
      }
      const state = provider?.awareness?.getStates()?.get(peer.clientId)
      const pos = resolvePeerCursorPos(editor, ydoc, state)
      if (pos === null) {
        showAlert(`${peer.name || "Peer"} hasn't placed cursor yet`, "info")
        setFollowedPeer(null)
        return
      }
      lastFollowedPosRef.current = pos
      isProgrammaticScrollRef.current = Date.now() + 750
      scrollEditorToPos(editor, pos)
      setFollowedPeer({
        clientId: peer.clientId,
        name: peer.name || "Collaborator",
        color: peer.color || "#f59e0b",
      })
    },
    [followedPeer?.clientId, provider, editor, ydoc]
  )

  useEffect(() => {
    if (!followedPeer || !provider?.awareness || !editor || !ydoc) return

    const syncFollowedCursor = () => {
      const states = provider.awareness.getStates()
      if (!states.has(followedPeer.clientId)) {
        showAlert(`${followedPeer.name || "Peer"} left`, "info")
        setFollowedPeer(null)
        return
      }
      const state = states.get(followedPeer.clientId)
      const pos = resolvePeerCursorPos(editor, ydoc, state)
      if (pos === null) {
        showAlert(`${followedPeer.name || "Peer"} hasn't placed cursor yet`, "info")
        setFollowedPeer(null)
        return
      }
      if (lastFollowedPosRef.current !== pos) {
        lastFollowedPosRef.current = pos
        isProgrammaticScrollRef.current = Date.now() + 750
        scrollEditorToPos(editor, pos)
      }
    }

    const cancelFollow = () => {
      setFollowedPeer(null)
    }

    const handleWindowScroll = () => {
      if (Date.now() > isProgrammaticScrollRef.current) {
        setFollowedPeer(null)
      }
    }

    provider.awareness.on("change", syncFollowedCursor)
    window.addEventListener("wheel", cancelFollow, { passive: true })
    window.addEventListener("touchmove", cancelFollow, { passive: true })
    window.addEventListener("scroll", handleWindowScroll, { passive: true })
    const editorDom = editor.view?.dom
    editorDom?.addEventListener("pointerdown", cancelFollow)
    editorDom?.addEventListener("keydown", cancelFollow)

    return () => {
      provider.awareness.off("change", syncFollowedCursor)
      window.removeEventListener("wheel", cancelFollow)
      window.removeEventListener("touchmove", cancelFollow)
      window.removeEventListener("scroll", handleWindowScroll)
      editorDom?.removeEventListener("pointerdown", cancelFollow)
      editorDom?.removeEventListener("keydown", cancelFollow)
    }
  }, [followedPeer, provider, editor, ydoc])

  const handleRenameSelf = useCallback(
    (nextName) => {
      const trimmed = String(nextName || "").trim()
      if (!trimmed) return
      const nextIdentity = {
        name: trimmed,
        color: pickColorFromString(trimmed),
      }
      updateTabCollaboratorIdentity(docId, nextIdentity)
      setCollaboratorIdentity((prev) => ({
        ...nextIdentity,
        tabId: prev?.tabId,
      }))
      if (!isCollabLink) {
        updateLocalUser({ data: { full_name: trimmed } })
      }
      showAlert(`Display name updated to "${trimmed}"`, "success", 2000)
    },
    [docId, isCollabLink]
  )

  const slashItems = useMemo(() => [
    {
      id: "h1",
      label: "Heading 1",
      desc: "Large section heading",
      run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      id: "h2",
      label: "Heading 2",
      desc: "Medium section heading",
      run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      id: "bullet",
      label: "Bullet List",
      desc: "Unordered bullet points",
      run: (ed) => ed.chain().focus().toggleBulletList().run(),
    },
    {
      id: "ordered",
      label: "Numbered List",
      desc: "Ordered step list",
      run: (ed) => ed.chain().focus().toggleOrderedList().run(),
    },
    {
      id: "task",
      label: "Task Checklist",
      desc: "Interactive checkbox list",
      run: (ed) => ed.chain().focus().toggleTaskList().run(),
    },
    {
      id: "strike",
      label: "Strikethrough",
      desc: "Cross out selected text",
      run: (ed) => ed.chain().focus().toggleStrike().run(),
    },
    {
      id: "link",
      label: "Hyperlink",
      desc: "Add or edit a web link",
      run: () => {
        setLinkUrlInput("")
        setShowLinkModal(true)
      },
    },
    {
      id: "code",
      label: "Code Block",
      desc: "Monospace code snippet",
      run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: "table",
      label: "Table (3×3)",
      desc: "Insert resizable table",
      run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: "image",
      label: "Image",
      desc: "Embed image by URL",
      run: () => {
        setImageUrlInput("")
        setShowImageModal(true)
      },
    },
  ], [])

  const filteredSlashItems = slashMenu
    ? slashItems.filter(
        (item) =>
          item.label.toLowerCase().includes(slashMenu.query) ||
          item.id.includes(slashMenu.query)
      )
    : []

  const executeSlashCommand = useCallback((item) => {
    if (!editor || !slashMenu) return
    editor.chain().focus().deleteRange({ from: slashMenu.from, to: slashMenu.to }).run()
    item.run(editor)
    setSlashMenu(null)
  }, [editor, slashMenu])

  // Load document collaborators + workspace members + live peers for @mention autocomplete
  useEffect(() => {
    if (!docId) return
    let active = true
    supabase
      .rpc("get_document_collaborators", { p_doc_id: docId })
      .then(({ data }) => {
        if (active && Array.isArray(data)) setDbCollaborators(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [docId])

  useEffect(() => {
    if (!workspaceId) {
      setWorkspaceMembers([])
      return
    }
    let active = true
    supabase
      .from("workspace_members")
      .select("*")
      .eq("workspace_id", workspaceId)
      .then(({ data }) => {
        if (active && Array.isArray(data)) setWorkspaceMembers(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [workspaceId])

  useEffect(() => {
    if (!provider?.awareness) return
    const bump = () => setAwarenessStatesTick((t) => t + 1)
    bump()
    provider.awareness.on("change", bump)
    return () => {
      provider.awareness.off("change", bump)
    }
  }, [provider])

  const mentionCandidates = useMemo(() => {
    return mergeMentionCandidates({
      dbCollaborators,
      workspaceMembers,
      awarenessStates: provider?.awareness?.getStates() || null,
      localClientId: provider?.awareness?.clientID ?? null,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dbCollaborators, workspaceMembers, provider, awarenessStatesTick])

  const filteredMentionItems = mentionMenu
    ? filterMentionCandidates(mentionCandidates, mentionMenu.query, 6)
    : []

  const executeMention = useCallback(
    (candidate) => {
      if (!editor || !mentionMenu || !candidate) return
      const label = candidate.label || candidate.email
      if (!label) return

      editor
        .chain()
        .focus()
        .deleteRange({ from: mentionMenu.from, to: mentionMenu.to })
        .insertContent([
          { type: "text", marks: [{ type: "bold" }], text: `@${label}` },
          { type: "text", text: " " },
        ])
        .run()

      setMentionMenu(null)
      dispatchMentionNotifications({
        ydoc,
        documentId: docId,
        documentTitle: currentTitle || "Untitled Document",
        senderId: user?.id || "local-user",
        senderName: collaboratorIdentity.name || user?.email || "Collaborator",
        candidates: [candidate],
        sourceLabel: "document",
      }).catch(() => {})
      showAlert(`Tagged @${label}`, "success", 2000)
    },
    [editor, mentionMenu, ydoc, docId, currentTitle, user?.id, user?.email, collaboratorIdentity.name]
  )

  const commitInlineTitle = async () => {
    const trimmed = currentTitle.trim() || "Untitled Document"
    setCurrentTitle(trimmed)
    if (trimmed === lastSavedTitleRef.current || !(isOwner || isEditor)) return
    const { error } = await supabase
      .from("documents")
      .update({ title: trimmed })
      .eq("id", docId)
    if (error) {
      showAlert("Failed to update title", "error")
    } else {
      lastSavedTitleRef.current = trimmed
      ydoc?.getMap("codraft-meta")?.set("title", trimmed)
      logDocumentActivity({
        documentId: docId,
        actorId: user?.id,
        actorEmail: collaboratorIdentity.name || user?.email,
        actionType: "document_renamed",
        summary: `${collaboratorIdentity.name || "Collaborator"} renamed document to "${trimmed}"`,
        ydoc,
      })
      showAlert("Title updated", "success", 2000)
    }
  }

  const addImage = useCallback(() => {
    setImageUrlInput("")
    setShowImageModal(true)
  }, [])

  const handleInsertImageSubmit = (e) => {
    e.preventDefault()
    const trimmed = imageUrlInput.trim()
    if (trimmed && editor) {
      editor.chain().focus().setImage({ src: trimmed }).run()
    }
    setShowImageModal(false)
    setImageUrlInput("")
  }

  const handleImageFileUpload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file || !editor) return

    const errMsg = validateEditorImageFile(file)
    if (errMsg) {
      showAlert(errMsg, "error")
      return
    }

    setUploadingImage(true)
    try {
      let imageUrl = ""
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_")
      const path = `${docId}/${Date.now()}-${safeName}`
      const { error: uploadErr } = await supabase.storage
        .from("document-images")
        .upload(path, file, { upsert: true })

      if (!uploadErr) {
        const { data } = supabase.storage.from("document-images").getPublicUrl(path)
        imageUrl = data?.publicUrl || ""
      }

      if (!imageUrl) {
        imageUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result || ""))
          reader.onerror = () => reject(new Error("Could not read image file."))
          reader.readAsDataURL(file)
        })
      }

      editor.chain().focus().setImage({ src: imageUrl }).run()
      setShowImageModal(false)
      setImageUrlInput("")
      showAlert("Image inserted", "success", 2000)
    } catch (err) {
      showAlert(err.message || "Failed to upload image.", "error")
    } finally {
      setUploadingImage(false)
    }
  }

  const openLinkModal = () => {
    if (!editor) return
    const existingHref = editor.getAttributes("link")?.href || ""
    setLinkUrlInput(existingHref)
    setShowLinkModal(true)
  }

  const handleInsertLinkSubmit = (e) => {
    e.preventDefault()
    if (!editor) return
    const trimmed = linkUrlInput.trim()
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run()
      setShowLinkModal(false)
      return
    }

    const withScheme = /^(https?:|mailto:|\/)/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`

    if (/^(javascript:|data:|vbscript:)/i.test(withScheme)) {
      showAlert("Unsafe URL scheme is not allowed.", "error")
      return
    }

    editor.chain().focus().extendMarkRange("link").setLink({ href: withScheme }).run()
    setShowLinkModal(false)
    setLinkUrlInput("")
  }

  const handleRemoveLink = () => {
    if (!editor) return
    editor.chain().focus().extendMarkRange("link").unsetLink().run()
    setShowLinkModal(false)
    setLinkUrlInput("")
  }

  useEffect(() => {
    if (userRole && !["owner", "editor", "viewer"].includes(userRole)) {
      alert("You do not have permission to access this document.")
      navigate("/")
    }
  }, [userRole, navigate])

  const persistDocumentContent = useCallback(
    async (targetDocId, targetYdoc) => {
      if (!targetDocId || !targetYdoc) return { error: new Error("Missing document") }
      const { data: docData } = await supabase
        .from("documents")
        .select("title")
        .eq("id", targetDocId)
        .maybeSingle()

      const resolvedTitle = docData?.title || currentTitle || "Untitled Document"
      const update = Y.encodeStateAsUpdate(targetYdoc)
      const base64 = uint8ToBase64(update)

      if (docData) {
        const res = await supabase
          .from("documents")
          .update({ content: base64 })
          .eq("id", targetDocId)
        return { error: res.error || null, resolvedTitle }
      }

      const res = await supabase
        .from("documents")
        .upsert(
          {
            id: targetDocId,
            title: resolvedTitle,
            owner_id: user?.id || "local-user",
            content: base64,
          },
          { onConflict: "id" }
        )
      return { error: res.error || null, resolvedTitle }
    },
    [currentTitle, user?.id]
  )

  const flushAutoSave = useCallback(async () => {
    if (!docId || !ydoc || !canPersistRef.current) return true
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    if (autoSaveRetryTimerRef.current) {
      clearTimeout(autoSaveRetryTimerRef.current)
      autoSaveRetryTimerRef.current = null
    }
    if (saveInFlightRef.current) return false

    saveInFlightRef.current = true
    setSaveStatus("saving")
    try {
      const { error } = await persistDocumentContent(docId, ydoc)
      if (error) {
        pendingDirtyRef.current = true
        setSaveStatus("error")
        autoSaveRetryTimerRef.current = setTimeout(() => {
          flushAutoSave()
        }, 5000)
        return false
      }
      pendingDirtyRef.current = false
      setSaveStatus("saved")
      setLastSavedAt(Date.now())
      return true
    } catch {
      pendingDirtyRef.current = true
      setSaveStatus("error")
      autoSaveRetryTimerRef.current = setTimeout(() => {
        flushAutoSave()
      }, 5000)
      return false
    } finally {
      saveInFlightRef.current = false
    }
  }, [docId, ydoc, persistDocumentContent])

  async function saveDocument(docId, ydoc) {
    if (!canPersistRef.current) return
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    if (autoSaveRetryTimerRef.current) {
      clearTimeout(autoSaveRetryTimerRef.current)
      autoSaveRetryTimerRef.current = null
    }
    setSaveStatus("saving")
    try {
      const { error } = await persistDocumentContent(docId, ydoc)

      if (error) {
        console.error("Error saving document:", error)
        pendingDirtyRef.current = true
        setSaveStatus("error")
        showAlert("Failed to save document.", "error")
      } else {
        pendingDirtyRef.current = false
        setSaveStatus("saved")
        setLastSavedAt(Date.now())
        showAlert("Save successful", "success")
        console.log("✅ Document saved")
        await saveSnapshot(docId, ydoc, {
          isAutoSave: true,
          userId: user?.id || null,
          authorEmail: collaboratorIdentity.name || user?.email || null,
        })
        await logDocumentActivity({
          documentId: docId,
          actorId: user?.id,
          actorEmail: collaboratorIdentity.name || user?.email,
          actionType: "document_saved",
          summary: `${collaboratorIdentity.name || "Collaborator"} saved the document`,
          ydoc,
        })
      }
      setMobileMenuOpen(false)
    } catch (err) {
      console.error("Unexpected error saving doc:", err)
      pendingDirtyRef.current = true
      setSaveStatus("error")
      showAlert("Failed to save document.", "error")
    }
  }

  useEffect(() => {
    flushAutoSaveRef.current = flushAutoSave
  }, [flushAutoSave])

  useEffect(() => {
    saveDocActionRef.current = () => {
      if (canPersistRef.current && docId && ydoc) {
        saveDocument(docId, ydoc)
      }
    }
  })
  async function saveSnapshot(
    docId,
    ydoc,
    { isAutoSave = false, versionName = null, userId = null, authorEmail = null } = {}
  ) {
    try {
      const update = Y.encodeStateAsUpdate(ydoc)
      const base64 = uint8ToBase64(update)
      const resolvedAuthorEmail = authorEmail || collaboratorIdentity.name || user?.email || null

      let { data: insertedRows, error } = await supabase
        .from("document_versions")
        .insert({
          doc_id: docId,
          snapshot: base64,
          is_auto_save: isAutoSave,
          version_name: versionName,
          user_id: userId,
          author_email: resolvedAuthorEmail,
        })
        .select()

      if (error && String(error.message || "").includes("author_email")) {
        const retry = await supabase
          .from("document_versions")
          .insert({
            doc_id: docId,
            snapshot: base64,
            is_auto_save: isAutoSave,
            version_name: versionName,
            user_id: userId,
          })
          .select()
        error = retry.error
        insertedRows = retry.data
      }

      if (error) {
        console.error("Error saving snapshot:", error)

        // ❗ For manual saves, let caller (SaveVersionModal) handle the error
        if (!isAutoSave) {
          throw error
        }
        // For auto-saves, just log and continue
        return
      }

      const savedRow = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows
      if (ydoc && savedRow?.id) {
        try {
          ydoc.getMap("codraft-versions").set(savedRow.id, savedRow)
        } catch {
          // ignore Yjs version sync errors
        }
      }

      if (!isAutoSave && versionName) {
        await logDocumentActivity({
          documentId: docId,
          actorId: userId || user?.id,
          actorEmail: resolvedAuthorEmail,
          actionType: "version_saved",
          summary: `${resolvedAuthorEmail || "Collaborator"} saved version "${versionName}"`,
          ydoc,
        })
      }

      console.log("✅ Snapshot saved", { isAutoSave, versionName })

      // Auto-prune auto-saves beyond the latest 20 to conserve storage
      if (isAutoSave) {
        const { data: oldAutos } = await supabase
          .from("document_versions")
          .select("id")
          .eq("doc_id", docId)
          .eq("is_auto_save", true)
          .order("created_at", { ascending: false })
          .range(20, 100)

        if (oldAutos && oldAutos.length > 0) {
          await supabase
            .from("document_versions")
            .delete()
            .in("id", oldAutos.map((row) => row.id))
        }
      }
    } catch (err) {
      console.error("Unexpected error saving snapshot:", err)
      if (!isAutoSave) {
        // Re-throw for manual path so modal can show the error
        throw err
      }
    }
  }


  async function loadVersions(docId) {
    try {
      setIsLoadingVersions(true)

      let { data, error } = await supabase
        .from("document_versions")
        .select("id, created_at, version_name, is_auto_save, user_id, author_email")
        .eq("doc_id", docId)
        .order("created_at", { ascending: false })

      if (error && String(error.message || "").includes("author_email")) {
        const fallback = await supabase
          .from("document_versions")
          .select("id, created_at, version_name, is_auto_save, user_id")
          .eq("doc_id", docId)
          .order("created_at", { ascending: false })
        data = fallback.data
        error = fallback.error
      }

      if (error) {
        console.error("Error loading versions:", error)
        showAlert("Failed to load version history.", "error")
        return
      }

      const byId = new Map()
      ;(data || []).forEach((v) => {
        if (v?.id) {
          byId.set(v.id, {
            ...v,
            author_email:
              v.author_email ||
              (v.user_id && v.user_id === user?.id ? collaboratorIdentity.name || user.email : null),
          })
        }
      })

      if (ydoc) {
        ydoc.getMap("codraft-versions").forEach((v, key) => {
          if (!v) return
          const id = v.id || key
          if (!byId.has(id)) {
            byId.set(id, { ...v, id })
          }
        })
      }

      const enriched = Array.from(byId.values()).sort((a, b) =>
        String(b.created_at || "").localeCompare(String(a.created_at || ""))
      )
      setVersions(enriched)
      setShowHistory(true)
    } catch (err) {
      console.error("Unexpected error loading versions:", err)
    } finally {
      setIsLoadingVersions(false)
    }
  }

  async function previewVersion(versionId) {
    try {
      const { data } = await supabase
        .from("document_versions")
        .select("snapshot")
        .eq("id", versionId)
        .maybeSingle()

      const snapshot = data?.snapshot || ydoc?.getMap("codraft-versions")?.get(versionId)?.snapshot
      if (!snapshot) return ""

      const binaryString = atob(snapshot)
      const update = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        update[i] = binaryString.charCodeAt(i)
      }

      const tempDoc = new Y.Doc()
      Y.applyUpdate(tempDoc, update)
      const xml = tempDoc.getXmlFragment("default")
      const lines = []
      xml.toArray().forEach((node) => {
        const text = node.toString().replace(/<[^>]+>/g, "").trim()
        if (text) lines.push(text)
      })
      tempDoc.destroy()
      return lines.join("\n")
    } catch (err) {
      console.error("Error previewing version:", err)
      return ""
    }
  }

  async function restoreVersion(versionId) {
    try {
      const { data, error } = await supabase
        .from("document_versions")
        .select("snapshot")
        .eq("id", versionId)
        .maybeSingle()

      const snapshot = data?.snapshot || ydoc?.getMap("codraft-versions")?.get(versionId)?.snapshot
      if (error && !snapshot) {
        console.error("Error fetching snapshot:", error)
        showAlert("Failed to load selected version.", "error")
        return
      }

      if (!snapshot) {
        showAlert("No snapshot data found.", "error")
        return
      }

      // F48: Preserve current state as a safety snapshot before restoring
      await saveSnapshot(docId, ydoc, {
        isAutoSave: true,
        versionName: "Before restore",
        userId: user?.id || null,
        authorEmail: collaboratorIdentity.name || user?.email || null,
      })

      // Decode base64 → Uint8Array
      const binaryString = atob(snapshot)
      const update = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        update[i] = binaryString.charCodeAt(i)
      }

      // 🔁 1) Build a temporary Y.Doc that represents the saved version
      const tempDoc = new Y.Doc()
      Y.applyUpdate(tempDoc, update)

      // Get the fragment Tiptap uses (default field)
      const tempFragment = tempDoc.getXmlFragment('default')

      // 🔁 2) Replace current document content with a clone of tempFragment
      ydoc.transact(() => {
        const fragment = ydoc.getXmlFragment('default')

        // Remove all existing nodes
        if (fragment.length) {
          fragment.delete(0, fragment.length)
        }

        // Clone nodes from the snapshot doc into the live doc
        const nodes = tempFragment.toArray().map(node => node.clone())

        if (nodes.length) {
          fragment.insert(0, nodes)
        }
      })

      // 📝 3) (Optional but recommended) persist new state to `documents` table
      try {
        const newUpdate = Y.encodeStateAsUpdate(ydoc)
        const newBase64 = uint8ToBase64(newUpdate)

        await supabase
          .from("documents")
          .update({ content: newBase64 })
          .eq("id", docId)
      } catch (persistErr) {
        console.warn("Restored in editor, but failed to persist main document:", persistErr)
      }

      showAlert("Document restored from selected version", "success")
      logDocumentActivity({
        documentId: docId,
        actorId: user?.id,
        actorEmail: collaboratorIdentity.name || user?.email,
        actionType: "version_restored",
        summary: `${collaboratorIdentity.name || "Collaborator"} restored a previous version`,
        ydoc,
      })
      setShowHistory(false)
    } catch (err) {
      console.error("Unexpected error restoring version:", err)
      showAlert("Failed to restore version.", "error")
    }
  }



  const handleRenameAndSave = async (newTitle) => {
    try {
      const update = Y.encodeStateAsUpdate(ydoc)
      const base64 = uint8ToBase64(update)

      const { error: upsertError } = await supabase
        .from("documents")
        .upsert(
          {
            id: docId,
            owner_id: user?.id || "local-user",
            title: newTitle,
            content: base64,
          },
          { onConflict: "id" }
        )

      if (upsertError) {
        throw upsertError
      }

      setCurrentTitle(newTitle)
      lastSavedTitleRef.current = newTitle
      ydoc?.getMap("codraft-meta")?.set("title", newTitle)

      await logDocumentActivity({
        documentId: docId,
        actorId: user?.id,
        actorEmail: collaboratorIdentity.name || user?.email,
        actionType: "document_renamed",
        summary: `${collaboratorIdentity.name || "Collaborator"} saved document as "${newTitle}"`,
        ydoc,
      })

      showAlert("✅ Document renamed and saved successfully", "success")
      setShowRenameModal(false)
    } catch (err) {
      console.error("Error saving document:", err)
      throw err
    }
  }

  function addTableStyles(html) {
    const parser = new DOMParser()
    const doc = parser.parseFromString(html, "text/html")

    // Style all tables
    doc.querySelectorAll("table").forEach((table) => {
      table.style.borderCollapse = "collapse"
      table.style.width = table.style.width || "100%"
    })

    // Style all table headers and cells
    doc.querySelectorAll("th, td").forEach((cell) => {
      cell.style.border = cell.style.border || "1px solid #000"
      cell.style.padding = cell.style.padding || "4px"
      cell.style.verticalAlign = cell.style.verticalAlign || "top"
    })

    return doc.body.innerHTML
  }

  async function downloadAsDocx() {
    if (!editor) return

    try {
      // 1) Get HTML from editor
      let html = editor.getHTML()

      // 2) Convert images to base64
      let htmlWithBase64Images = await convertImagesToBase64(html)

      // 3) Ensure empty paragraphs are preserved
      htmlWithBase64Images = htmlWithBase64Images.replace(
        /<p>(\s|<br\s*\/?>)*<\/p>/g,
        "<p>&#8203;</p>"
      )

      // 4) Inject table borders & formatting
      htmlWithBase64Images = addTableStyles(htmlWithBase64Images)

      // 5) Build HTML document for conversion
      const htmlContent = `<!DOCTYPE html>
      <html>
        <head><meta charset="utf-8" /></head>
        <body>${htmlWithBase64Images}</body>
      </html>`

      // 6) Resolve filename from Supabase (fallback to docId)
      let filename = `document-${docId}`
      try {
        const { data: docData, error: fetchError } = await supabase
          .from('documents')
          .select('title')
          .eq('id', docId)
          .single()

        if (!fetchError && docData?.title) {
          filename = String(docData.title)
        }
      } catch (err) {
        console.warn('Could not fetch title for filename, using fallback.', err)
      }

      // 7) Sanitize filename and ensure .docx extension
      const sanitize = (name) => {
        const trimmed = name.trim()
        const safe = trimmed.replace(/[/\\?%*:|"<>]/g, '-')
        return safe || `document-${docId}`
      }
      filename = sanitize(filename)
      if (!filename.toLowerCase().endsWith('.docx')) filename += '.docx'

      // 8) Convert and trigger download
      const converted = htmlDocx.asBlob(htmlContent)
      saveAs(converted, filename)

      setMobileMenuOpen(false)
    } catch (error) {
      console.error('Error exporting DOCX:', error)
    }
  }


  async function downloadAsPDF() {
    if (!editor) return
    const element = document.createElement("div")
    try {
      const htmlWithBase64Images = await convertImagesToBase64(editor.getHTML())
      const safeTitle = (currentTitle || `document-${docId}`)
        .trim()
        .replace(/[/\\?%*:|"<>]/g, "-") || `document-${docId}`

      const htmlContent = `
      <html>
        <head>
          <meta charset="utf-8">
          <style>
            @page { size: A4; margin: 20mm; }
            body {
              font-family: 'Times New Roman', serif;
              font-size: 12pt;
              line-height: 1.5;
              color: #000;
            }
            h1, h2, h3 { font-weight: bold; margin-bottom: 8px; }
            p { margin: 0 0 10px; }
            ul, ol { margin: 10px 0; padding-left: 20px; }
            img { display: block; max-width: 100%; }
            table { border-collapse: collapse; width: 100%; margin: 10px 0; }
            td, th { border: 1px solid #000; padding: 8px; }
          </style>
        </head>
        <body>${htmlWithBase64Images}</body>
      </html>
    `

      element.innerHTML = htmlContent
      element.style.position = "fixed"
      element.style.left = "-9999px"
      element.style.width = "180mm"
      document.body.appendChild(element)

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      })

      await pdf.html(element, {
        x: 10,
        y: 10,
        html2canvas: {
          scale: 0.8,
          useCORS: true,
          allowTaint: true,
        },
        callback: function (docInstance) {
          docInstance.save(`${safeTitle}.pdf`)
        },
      })
      setShowDownloadMenu(false)
      setMobileMenuOpen(false)
    } catch (err) {
      console.error("Error exporting PDF:", err)
      showAlert("Failed to export PDF.", "error")
    } finally {
      if (element.parentNode) {
        element.parentNode.removeChild(element)
      }
    }
  }

  function downloadAsMarkdown() {
    if (!editor) return
    try {
      const md = htmlToMarkdown(editor.getHTML())
      const safeTitle = (currentTitle || `document-${docId}`)
        .trim()
        .replace(/[/\\?%*:|"<>]/g, "-") || `document-${docId}`
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" })
      saveAs(blob, `${safeTitle}.md`)
      setShowDownloadMenu(false)
      setMobileMenuOpen(false)
    } catch (err) {
      console.error("Error exporting Markdown:", err)
      showAlert("Failed to export Markdown.", "error")
    }
  }

  async function convertImagesToBase64(html) {
    const parser = new DOMParser()
    const doc = parser.parseFromString(html, 'text/html')
    const images = doc.querySelectorAll('img')

    const promises = Array.from(images).map(async (img) => {
      try {
        const src = img.getAttribute('src')

        if (src.startsWith('data:')) {
          return
        }

        const response = await fetch(src)
        const blob = await response.blob()
        const base64 = await blobToBase64(blob)

        img.setAttribute('src', base64)
      } catch (error) {
        console.error('Error converting image:', error)
      }
    })

    await Promise.all(promises)
    return doc.body.innerHTML
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }

  // ✅ Show full loader only on true initial load
  if (isInitialLoad && (!editor || !user?.email || !providerSynced)) {
    return <SyncraftLoader message='Craft in Progress'></SyncraftLoader>
  }


  const handleUndo = () => {
    if (!editor) return
    editor.chain().focus().undo().run()
  }

  const handleRedo = () => {
    if (!editor) return
    editor.chain().focus().redo().run()
  }

  const handleGoHome = async () => {
    if (canPersistRef.current && (pendingDirtyRef.current || saveInFlightRef.current)) {
      const ok = await flushAutoSave()
      if (!ok) {
        setShowLeaveModal(true)
        return
      }
    }
    navigate("/")
  }
  return (
    <div
      className={`editor-shell ${darkMode ? "dark" : ""}`}
      style={{ "--editor-toolbar-height": `${toolbarHeight}px` }}
    >
      

      <div ref={toolbarRef} className="control-group">
        {/* Desktop Toolbar */}
        <div className="toolbar desktop-toolbar">
          <div className="group">
            <button
              onClick={handleGoHome}
              className="icon-button home-button"
              title="Go to Home"
            >
              <MdHome />
            </button>
            <input
              type="text"
              className="inline-doc-title"
              value={currentTitle}
              placeholder="Untitled Document"
              disabled={!(isOwner || isEditor)}
              onChange={(e) => setCurrentTitle(e.target.value)}
              onBlur={commitInlineTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.target.blur()
                }
              }}
              aria-label="Document title"
            />
          </div>
          {(isOwner || isEditor) && (
            <div className="group">
              <button
                onClick={() => saveDocument(docId, ydoc)}
                className="icon-button"
                title="Save Document (Ctrl+S)"
              >
                <MdSave />
              </button>

              {/* 🔖 Save named version (opens modal) */}
              <button
                onClick={() => setShowSaveVersionModal(true)}
                className="icon-button"
                title="Save Named Version"

              >
                <VscSaveAll />
              </button>

              <button
                onClick={() => loadVersions(docId)}
                className="icon-button"
                title="Version History"
              >
                <MdHistory />
              </button>
            </div>
          )}

          <div className="group">
            <button
              onClick={handleUndo}
              className="icon-button"
              title="Undo"
            >
              <MdUndo />
            </button>
            <button
              onClick={handleRedo}
              className="icon-button"
              title="Redo"
            >
              <MdRedo />
            </button>
          </div>


          <div className="group">
            <button onClick={() => editor.chain().focus().toggleBold().run()}
              className={editor.isActive('bold') ? 'active' : ''}
              title="Bold" aria-label="Bold">
              <MdFormatBold />
            </button>
            <button onClick={() => editor.chain().focus().toggleItalic().run()}
              className={editor.isActive('italic') ? 'active' : ''}
              title="Italic" aria-label="Italic">
              <MdFormatItalic />
            </button>
            <button onClick={() => editor.chain().focus().toggleUnderline().run()}
              className={editor.isActive('underline') ? 'active' : ''}
              title="Underline" aria-label="Underline">
              <MdFormatUnderlined />
            </button>
            <button onClick={() => editor.chain().focus().toggleStrike().run()}
              className={editor.isActive('strike') ? 'active' : ''}
              title="Strikethrough" aria-label="Strikethrough">
              <MdFormatStrikethrough />
            </button>
          </div>

          <div className="group">
            <button onClick={() => editor.chain().focus().toggleBulletList().run()}
              className={editor.isActive('bulletList') ? 'active' : ''}
              title="Bullet List" aria-label="Bullet List">
              <AiOutlineUnorderedList />
            </button>
            <button onClick={() => editor.chain().focus().toggleOrderedList().run()}
              className={editor.isActive('orderedList') ? 'active' : ''}
              title="Numbered List" aria-label="Numbered List">
              <AiOutlineOrderedList />
            </button>
            <button onClick={() => editor.chain().focus().toggleTaskList().run()}
              className={editor.isActive('taskList') ? 'active' : ''}
              title="Task Checklist" aria-label="Task Checklist">
              <MdCheckBox />
            </button>
          </div>

          <div className="group">
            <button onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
              <MdLooksOne />
            </button>
            <button onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
              <MdLooksTwo />
            </button>
            <button onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
              <MdLooks3 />
            </button>
          </div>

          <div className="group">
            <button onClick={() => editor.chain().focus().setTextAlign('left').run()}>
              <MdFormatAlignLeft />
            </button>
            <button onClick={() => editor.chain().focus().setTextAlign('center').run()}>
              <MdFormatAlignCenter />
            </button>
            <button onClick={() => editor.chain().focus().setTextAlign('right').run()}>
              <MdFormatAlignRight />
            </button>
          </div>

          <div className="group">
            <button onClick={addImage} title="Insert or Upload Image" aria-label="Insert Image"><MdImage /></button>
            <button
              onClick={openLinkModal}
              className={editor.isActive('link') ? 'active' : ''}
              title="Insert Hyperlink"
              aria-label="Insert Hyperlink"
            >
              <MdLink />
            </button>
          </div>

          <div className="group">
            <CodeBlockButton
              editor={editor}
              hideWhenUnavailable={true}
              onToggled={() => console.log('Code block toggled!')}
            />
          </div>

          <TableMenuDropdown editor={editor} />

          <div className="group">
            <select
              value={currentFont}
              onChange={(e) => {
                const v = e.target.value
                setCurrentFont(v)

                if (v === 'default') {
                  editor.chain().focus().unsetFontFamily().run()
                } else {
                  editor.chain().focus().setFontFamily(v).run()
                }
              }}
              className="editor-font-select"
              aria-label="Font family"
            >
              <option value="default">Font</option>
              <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
              <option value="Fraunces">Fraunces (Serif)</option>
              <option value="Inter">Inter</option>
              <option value="Georgia">Georgia</option>
              <option value="JetBrains Mono">JetBrains Mono</option>
            </select>
          </div>

          {(isOwner || isEditor) && (
            <div className="group download-menu-wrapper">
              <button
                className="icon-button"
                onClick={() => setShowDownloadMenu((prev) => !prev)}
                title="Download Document"
              >
                <MdDownload />
              </button>

              {showDownloadMenu && (
                <div
                  className="download-menu"
                  onMouseEnter={() => setShowDownloadMenu(true)}
                  onMouseLeave={() => setShowDownloadMenu(false)}
                >
                  <button onClick={downloadAsPDF} className="download-option">
                    <FaFilePdf className="format-icon pdf" />
                    <span>PDF</span>
                  </button>
                  <button onClick={downloadAsDocx} className="download-option">
                    <FaFileWord className="format-icon docx" />
                    <span>DOCX</span>
                  </button>
                  <button onClick={downloadAsMarkdown} className="download-option">
                    <FileCode className="format-icon md" size={16} />
                    <span>Markdown (.md)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {isOwner && (
            <div>
              <InviteCollaborator
                documentId={docId}
                documentTitle={currentTitle}
                inviterEmail={collaboratorIdentity.name || user?.email}
                onPublicChange={(nextPublic) => {
                  ydoc?.getMap("codraft-meta")?.set("isPublicViewOnly", nextPublic)
                }}
                onRevokeInviteToken={(tokenId) => {
                  if (!ydoc || !tokenId) return
                  const meta = ydoc.getMap("codraft-meta")
                  const existing = Array.isArray(meta.get("revokedInviteIds"))
                    ? meta.get("revokedInviteIds")
                    : []
                  if (!existing.includes(tokenId)) {
                    meta.set("revokedInviteIds", [...existing, tokenId])
                  }
                }}
              />
            </div>
          )}

          <div className="group toolbar-right-group">
            <span
              className={`sync-pill ${
                isReconnecting || connectionStatus === "connecting"
                  ? "syncing"
                  : connectionStatus === "connected" && providerSynced
                  ? "synced"
                  : "offline"
              }`}
            >
              <span className="sync-dot" aria-hidden="true" />
              {isReconnecting || connectionStatus === "connecting"
                ? "Syncing…"
                : connectionStatus === "connected" && providerSynced
                ? "Synced"
                : "Offline (Local)"}
            </span>
            {isViewer && <span className="view-only-badge">View Only</span>}
            <Collaborators
              provider={provider}
              onRenameSelf={handleRenameSelf}
              followedClientId={followedPeer?.clientId ?? null}
              onToggleFollowPeer={handleToggleFollowPeer}
            />
            <button
              type="button"
              onClick={() => setShowOutline((prev) => !prev)}
              className={`icon-button ${showOutline ? "active" : ""}`}
              title="Document Outline (TOC)"
              aria-label="Toggle document outline"
              aria-pressed={showOutline}
            >
              <ListTree size={18} />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPeerChat((prev) => !prev)
                setShowComments(false)
                setShowActivity(false)
                setSlashMenu(null)
                setMentionMenu(null)
              }}
              className={`icon-button comment-toggle-btn ${showPeerChat ? "active" : ""}`}
              title="Live Peer Chat"
              aria-label={`Toggle live peer chat${unreadChatCount > 0 ? ` (${unreadChatCount} unread)` : ""}`}
              aria-pressed={showPeerChat}
            >
              <MessageCircle size={18} />
              {unreadChatCount > 0 && (
                <span className="comment-count-badge">
                  {unreadChatCount > 9 ? "9+" : unreadChatCount}
                </span>
              )}
            </button>
            {!isPublicGuest && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setFocusReplaceInput(false)
                    setShowFindReplace((prev) => !prev)
                  }}
                  className={`icon-button ${showFindReplace ? "active" : ""}`}
                  title="Find & Replace (Ctrl+F)"
                  aria-label="Find and Replace"
                  aria-pressed={showFindReplace}
                >
                  <Search size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowComments((prev) => !prev)
                    setShowActivity(false)
                    setShowPeerChat(false)
                    setSlashMenu(null)
                    setMentionMenu(null)
                  }}
                  className={`icon-button comment-toggle-btn ${showComments ? "active" : ""}`}
                  title="Comments & @Mentions"
                  aria-label={`Toggle comments panel${openCommentsCount > 0 ? ` (${openCommentsCount} open)` : ""}`}
                  aria-pressed={showComments}
                >
                  <MessageSquare size={18} />
                  {openCommentsCount > 0 && (
                    <span className="comment-count-badge">
                      {openCommentsCount > 9 ? "9+" : openCommentsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowActivity((prev) => !prev)
                    setShowComments(false)
                    setShowPeerChat(false)
                    setSlashMenu(null)
                    setMentionMenu(null)
                  }}
                  className={`icon-button ${showActivity ? "active" : ""}`}
                  title="Document Activity Feed"
                  aria-label="Toggle activity feed"
                  aria-pressed={showActivity}
                >
                  <Activity size={18} />
                </button>
              </>
            )}
            <NotificationBell
              user={isPublicGuest ? null : user}
              variant="toolbar"
              localAuthorName={collaboratorIdentity.name}
            />
            <button
              type="button"
              onClick={toggleTheme}
              className="icon-button"
              title={darkMode ? "Light Mode" : "Dark Mode"}
              aria-label="Toggle theme"
              aria-pressed={darkMode}
            >
              {darkMode ? <MdLightMode /> : <MdDarkMode />}
            </button>
          </div>
        </div>

        {/* Mobile Hamburger Menu */}
        <div className="mobile-only mobile-header">
          <div className="mobile-collaborators">
            <Collaborators
              provider={provider}
              onRenameSelf={handleRenameSelf}
              followedClientId={followedPeer?.clientId ?? null}
              onToggleFollowPeer={handleToggleFollowPeer}
            />
          </div>
          <div className="mobile-header-actions">
            <NotificationBell
              user={isPublicGuest ? null : user}
              variant="toolbar"
              localAuthorName={collaboratorIdentity.name}
            />
            <button
              type="button"
              className="hamburger-button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <MdMenu />
            </button>
          </div>
        </div>

        {/* Mobile Menu Overlay */}
        <div
          className={`mobile-menu-overlay ${mobileMenuOpen ? 'open' : ''}`}
          onClick={() => setMobileMenuOpen(false)}
        />

        {/* Mobile Menu Sidebar */}
        <div className={`mobile-menu ${mobileMenuOpen ? 'open' : ''}`}>
          <div className="mobile-menu-header">
            <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Menu</h3>
            <button
              onClick={() => setMobileMenuOpen(false)}
              style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: '#374151' }}
            >
              <MdClose />
            </button>
          </div>

          <div className="mobile-menu-content">
            {(isOwner || isEditor) && (
              <div className="mobile-menu-section">
                <div className="mobile-menu-section-title">Document</div>
                <div className="mobile-menu-buttons">
                  <button onClick={() => saveDocument(docId, ydoc)} className="mobile-menu-button">
                    <MdSave /> Save Document
                  </button>
                  <button onClick={downloadAsPDF} className="mobile-menu-button">
                    <FaFilePdf className="pdf" /> Download PDF
                  </button>
                  <button onClick={downloadAsDocx} className="mobile-menu-button">
                    <FaFileWord className="docx" /> Download DOCX
                  </button>
                </div>
              </div>
            )}

            <div className="mobile-menu-section">
              <div className="mobile-menu-section-title">Formatting</div>
              <div className="mobile-menu-buttons">
                <button onClick={() => { editor.chain().focus().toggleBold().run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdFormatBold /> Bold
                </button>
                <button onClick={() => { editor.chain().focus().toggleItalic().run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdFormatItalic /> Italic
                </button>
                <button onClick={() => { editor.chain().focus().toggleUnderline().run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdFormatUnderlined /> Underline
                </button>
              </div>
            </div>

            <div className="mobile-menu-section">
              <div className="mobile-menu-section-title">Lists & Headings</div>
              <div className="mobile-menu-buttons">
                <button onClick={() => { editor.chain().focus().toggleBulletList().run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <AiOutlineUnorderedList /> Bullet List
                </button>
                <button onClick={() => { editor.chain().focus().toggleOrderedList().run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <AiOutlineOrderedList /> Numbered List
                </button>
                <button onClick={() => { editor.chain().focus().toggleHeading({ level: 1 }).run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdLooksOne /> Heading 1
                </button>
                <button onClick={() => { editor.chain().focus().toggleHeading({ level: 2 }).run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdLooksTwo /> Heading 2
                </button>
              </div>
            </div>

            <div className="mobile-menu-section">
              <div className="mobile-menu-section-title">Alignment</div>
              <div className="mobile-menu-buttons">
                <button onClick={() => { editor.chain().focus().setTextAlign('left').run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdFormatAlignLeft /> Align Left
                </button>
                <button onClick={() => { editor.chain().focus().setTextAlign('center').run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdFormatAlignCenter /> Align Center
                </button>
                <button onClick={() => { editor.chain().focus().setTextAlign('right').run(); setMobileMenuOpen(false); }} className="mobile-menu-button">
                  <MdFormatAlignRight /> Align Right
                </button>
              </div>
            </div>

            <div className="mobile-menu-section">
              <div className="mobile-menu-section-title">Insert</div>
              <div className="mobile-menu-buttons">
                <button
                  onClick={() => {
                    addImage()
                    setMobileMenuOpen(false)
                  }}
                  className="mobile-menu-button"
                >
                  <MdImage /> Add Image
                </button>
                <button
                  onClick={() => {
                    editor
                      .chain()
                      .focus()
                      .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                      .run()
                    setMobileMenuOpen(false)
                  }}
                  className="mobile-menu-button"
                >
                  Insert Table
                </button>
                <button
                  onClick={() => {
                    editor.chain().focus().deleteTable().run()
                    setMobileMenuOpen(false)
                  }}
                  className="mobile-menu-button"
                >
                  Delete Table
                </button>
              </div>
            </div>

            <div className="mobile-menu-section">
              <div className="mobile-menu-section-title">Navigation & Chat</div>
              <div className="mobile-menu-buttons">
                <button
                  onClick={() => {
                    setShowOutline((prev) => !prev)
                    setMobileMenuOpen(false)
                  }}
                  className="mobile-menu-button"
                >
                  <ListTree size={16} /> Document Outline
                </button>
                <button
                  onClick={() => {
                    setShowPeerChat(true)
                    setShowComments(false)
                    setShowActivity(false)
                    setSlashMenu(null)
                    setMentionMenu(null)
                    setMobileMenuOpen(false)
                  }}
                  className="mobile-menu-button"
                >
                  <MessageCircle size={16} /> Peer Chat{unreadChatCount > 0 ? ` (${unreadChatCount})` : ""}
                </button>
              </div>
            </div>

            {!isPublicGuest && (
              <div className="mobile-menu-section">
                <div className="mobile-menu-section-title">Collaboration</div>
                <div className="mobile-menu-buttons">
                  <button
                    onClick={() => {
                      setShowComments(true)
                      setShowActivity(false)
                      setShowPeerChat(false)
                      setMobileMenuOpen(false)
                    }}
                    className="mobile-menu-button"
                  >
                    <MessageSquare size={16} /> Comments
                  </button>
                  <button
                    onClick={() => {
                      setShowActivity(true)
                      setShowComments(false)
                      setShowPeerChat(false)
                      setMobileMenuOpen(false)
                    }}
                    className="mobile-menu-button"
                  >
                    <Activity size={16} /> Activity Feed
                  </button>
                </div>
              </div>
            )}

            <div className="mobile-menu-section">
              <div className="mobile-menu-buttons">
                <button
                  onClick={() => {
                    setMobileMenuOpen(false)
                    handleGoHome()
                  }}
                  className="mobile-menu-button"
                >
                  <MdHome /> Home
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {followedPeer && (
        <div className="following-peer-pill" role="status" aria-live="polite">
          <span
            className="following-peer-dot"
            style={{ background: followedPeer.color || "#f59e0b" }}
            aria-hidden="true"
          />
          <span>Following {followedPeer.name}</span>
          <button
            type="button"
            className="following-peer-stop"
            onClick={() => setFollowedPeer(null)}
          >
            Stop
          </button>
        </div>
      )}

      <div className={`editor-workspace-row ${showOutline ? "with-outline" : ""}`}>
        <DocumentOutline
          isOpen={showOutline}
          onClose={() => setShowOutline(false)}
          editor={editor}
        />
        <EditorContent className='editor-div' editor={editor} />
      </div>

      <FindReplaceBar
        isOpen={showFindReplace}
        onClose={() => setShowFindReplace(false)}
        editor={editor}
        canEdit={isOwner || isEditor}
        focusReplace={focusReplaceInput}
      />

      <FloatingBubbleMenu editor={editor} position={bubbleMenuPos} />

      <SlashCommandMenu
        slashMenu={slashMenu}
        items={filteredSlashItems}
        onExecute={executeSlashCommand}
        onDismiss={() => setSlashMenu(null)}
      />

      <MentionMenu
        mentionMenu={mentionMenu}
        items={filteredMentionItems}
        onSelect={executeMention}
        onDismiss={() => setMentionMenu(null)}
      />

      <EditorStatusBar
        words={docStats.words}
        chars={docStats.chars}
        isLiveSynced={connectionStatus === "connected" && providerSynced}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        onRetrySave={flushAutoSave}
      />

      {showImageModal && (
        <div
          className="inline-modal-overlay"
          onClick={() => setShowImageModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="insert-image-title"
        >
          <div className="inline-modal" onClick={(e) => e.stopPropagation()}>
            <h3 id="insert-image-title">Insert or Upload Image</h3>
            <div style={{ marginBottom: "0.75rem" }}>
              <label
                htmlFor="editor-image-file"
                style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}
              >
                Upload image from device (PNG, JPEG, WebP, GIF · max 5MB)
              </label>
              <input
                id="editor-image-file"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleImageFileUpload}
                disabled={uploadingImage}
              />
            </div>
            <form onSubmit={handleInsertImageSubmit}>
              <label
                htmlFor="editor-image-url"
                style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.35rem" }}
              >
                Or paste image URL
              </label>
              <input
                id="editor-image-url"
                type="url"
                placeholder="https://example.com/image.png"
                aria-label="Image URL"
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                disabled={uploadingImage}
                required
              />
              <div className="inline-modal-actions">
                <button type="button" className="btn-cancel" onClick={() => setShowImageModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-confirm" disabled={uploadingImage}>
                  {uploadingImage ? "Uploading..." : "Insert URL"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showLinkModal && (
        <div
          className="inline-modal-overlay"
          onClick={() => setShowLinkModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="insert-link-title"
        >
          <div className="inline-modal" onClick={(e) => e.stopPropagation()}>
            <h3 id="insert-link-title">Insert or Edit Hyperlink</h3>
            <form onSubmit={handleInsertLinkSubmit}>
              <input
                type="text"
                placeholder="https://example.com"
                aria-label="Hyperlink URL"
                value={linkUrlInput}
                onChange={(e) => setLinkUrlInput(e.target.value)}
                autoFocus
              />
              <div className="inline-modal-actions">
                {editor?.isActive("link") && (
                  <button type="button" className="btn-cancel" onClick={handleRemoveLink}>
                    Remove Link
                  </button>
                )}
                <button type="button" className="btn-cancel" onClick={() => setShowLinkModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-confirm">
                  Apply Link
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showLeaveModal && (
        <div
          className="inline-modal-overlay"
          onClick={() => setShowLeaveModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-editor-title"
        >
          <div className="inline-modal" onClick={(e) => e.stopPropagation()}>
            <h3 id="leave-editor-title">Unsaved Cloud Changes</h3>
            <p className="inline-modal-desc">
              Your latest edits could not be flushed to the cloud yet (saved locally in this browser). Leave anyway?
            </p>
            <div className="inline-modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setShowLeaveModal(false)}>
                Stay
              </button>
              <button type="button" className="btn-confirm" onClick={() => navigate("/")}>
                Leave Editor
              </button>
            </div>
          </div>
        </div>
      )}

      {showRenameModal && (
        <RenameModal
          currentTitle={currentTitle}
          onRename={handleRenameAndSave}
          onCancel={() => setShowRenameModal(false)}
        />
      )}
      {showSaveVersionModal && (
        <SaveVersionModal
          onSave={async (versionName) => {
            // This is what your modal calls
            await saveSnapshot(docId, ydoc, {
              isAutoSave: false,
              versionName,
              userId: user?.id || null,
              authorEmail: collaboratorIdentity.name || user?.email || null,
            })
          }}
          onCancel={() => setShowSaveVersionModal(false)}
        />
      )}
      {showHistory && (
        <VersionHistoryModal
          versions={versions}
          isLoading={isLoadingVersions}
          onRestore={restoreVersion}
          onPreview={previewVersion}
          currentText={editor?.getText() || ""}
          onClose={() => setShowHistory(false)}
        />
      )}
      <CommentsPanel
        isOpen={showComments}
        onClose={() => setShowComments(false)}
        documentId={docId}
        documentTitle={currentTitle}
        user={user}
        authorName={collaboratorIdentity.name}
        canComment={userRole === "owner" || userRole === "editor"}
        ydoc={ydoc}
        provider={provider}
        selectedQuote={
          editor && !editor.state.selection.empty
            ? editor.state.doc.textBetween(
                editor.state.selection.from,
                editor.state.selection.to,
                " "
              )
            : ""
        }
      />
      <ActivityFeedPanel
        isOpen={showActivity}
        onClose={() => setShowActivity(false)}
        documentId={docId}
        ydoc={ydoc}
      />
      <PeerChatPanel
        isOpen={showPeerChat}
        onClose={() => setShowPeerChat(false)}
        ydoc={ydoc}
        documentId={docId}
        documentTitle={currentTitle}
        senderName={collaboratorIdentity.name || user?.email || "Collaborator"}
        senderColor={collaboratorIdentity.color || "#0f766e"}
        senderId={user?.id || "local-user"}
        senderTabId={collaboratorIdentity.tabId || null}
        mentionCandidates={mentionCandidates}
      />
      <div className="alert-container">
        {alerts.map(alert => (
          <AlertToast
            key={alert.id}
            message={alert.message}
            type={alert.type}
            duration={alert.duration}
            onClose={() => removeAlert(alert.id)}
          />
        ))}
      </div>

    </div>
  )
}

export default Tiptap