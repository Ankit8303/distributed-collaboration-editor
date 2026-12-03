import { useEffect, useState } from "react"

const TYPING_STALE_MS = 3500

export function formatTypingLabel(names) {
  if (!names || names.length === 0) return ""
  if (names.length === 1) return `${names[0]} is typing…`
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`
  return `${names.length} collaborators are typing…`
}

export default function Collaborators({
  provider,
  onRenameSelf = null,
  followedClientId = null,
  onToggleFollowPeer = null,
}) {
  const [users, setUsers] = useState([])
  const [typingNames, setTypingNames] = useState([])
  const [hoveredUser, setHoveredUser] = useState(null)
  const [editingSelf, setEditingSelf] = useState(false)
  const [draftName, setDraftName] = useState("")

  useEffect(() => {
    if (!provider?.awareness) return

    const updateUsers = () => {
      const now = Date.now()
      const localClientId = provider.awareness.clientID
      const entries = Array.from(provider.awareness.getStates().entries())
      setUsers(
        entries
          .filter(([, state]) => Boolean(state?.user))
          .map(([clientId, state]) => ({
            ...state.user,
            clientId,
            hasCursor: Boolean(state?.cursor?.head || state?.cursor?.anchor),
            isLocal: clientId === localClientId,
          }))
      )

      const activeTypers = []
      entries.forEach(([clientId, state]) => {
        if (clientId === localClientId) return
        if (state?.typing?.isTyping && (!state.typing.lastTypedAt || now - state.typing.lastTypedAt < TYPING_STALE_MS)) {
          const displayName = state.user?.name || "Collaborator"
          if (!activeTypers.includes(displayName)) {
            activeTypers.push(displayName)
          }
        }
      })
      setTypingNames(activeTypers)
    }

    updateUsers()
    provider.awareness.on("change", updateUsers)
    const sweepTimer = setInterval(updateUsers, 1200)

    return () => {
      clearInterval(sweepTimer)
      provider.awareness.off("change", updateUsers)
    }
  }, [provider])

  // Extract initials from display name or email
  const getInitials = (name) => {
    if (!name) return "?"
    const cleaned = String(name).split("@")[0].trim()
    const parts = cleaned.split(/[\s._-]+/).filter(Boolean)
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase()
    }
    return cleaned.slice(0, 2).toUpperCase()
  }

  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: "0.25rem",
      position: "relative"
    }}>
      {users.map((u, idx) => {
        const isFollowed = !u?.isLocal && followedClientId != null && u?.clientId === followedClientId
        const isInteractiveSelf = Boolean(u?.isLocal && onRenameSelf)
        const isInteractivePeer = Boolean(!u?.isLocal && onToggleFollowPeer)
        const isInteractive = isInteractiveSelf || isInteractivePeer

        return (
        <div
          key={u?.clientId ?? idx}
          className={isFollowed ? "collab-avatar-following" : undefined}
          onMouseEnter={() => setHoveredUser(idx)}
          onMouseLeave={() => setHoveredUser(null)}
          onClick={() => {
            if (isInteractiveSelf) {
              setDraftName(u.name || "")
              setEditingSelf((prev) => !prev)
            } else if (isInteractivePeer) {
              onToggleFollowPeer(u)
            }
          }}
          role={isInteractive ? "button" : undefined}
          tabIndex={isInteractive ? 0 : undefined}
          aria-pressed={isInteractivePeer ? isFollowed : undefined}
          onKeyDown={(e) => {
            if (!isInteractive) return
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault()
              if (isInteractiveSelf) {
                setDraftName(u.name || "")
                setEditingSelf((prev) => !prev)
              } else if (isInteractivePeer) {
                onToggleFollowPeer(u)
              }
            }
          }}
          aria-label={
            isInteractiveSelf
              ? `Change your display name (${u.name})`
              : isInteractivePeer
              ? isFollowed
                ? `Stop following ${u.name || "collaborator"}`
                : `Follow ${u.name || "collaborator"}'s cursor`
              : undefined
          }
          style={{
            position: "relative",
            width: "32px",
            height: "32px",
            borderRadius: "50%",
            background: u?.color || "#6b7280",
            color: "white",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "0.75rem",
            fontWeight: "600",
            cursor: isInteractive ? "pointer" : "default",
            border: u?.isLocal
              ? "2px solid #0f766e"
              : isFollowed
              ? "2px solid #f59e0b"
              : "2px solid white",
            boxShadow: isFollowed
              ? "0 0 0 3px rgba(245, 158, 11, 0.35)"
              : "0 2px 4px rgba(0,0,0,0.1)",
            transition: "transform 0.2s ease, box-shadow 0.2s ease",
            transform: hoveredUser === idx || isFollowed ? "scale(1.08)" : "scale(1)",
            zIndex: hoveredUser === idx || isFollowed || (u?.isLocal && editingSelf) ? 10 : 1
          }}
        >
          {getInitials(u?.name)}
          
          {/* Tooltip on hover */}
          {hoveredUser === idx && !(u?.isLocal && editingSelf) && (
            <div style={{
              position: "absolute",
              top: "calc(100% + 8px)",
              left: "50%",
              transform: "translateX(-50%)",
              background: "#1f2937",
              color: "white",
              padding: "0.4rem 0.75rem",
              borderRadius: "6px",
              fontSize: "0.8rem",
              whiteSpace: "nowrap",
              boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
              zIndex: 1000,
              animation: "fadeIn 0.2s ease"
            }}>
              {u?.name || "Anonymous"}
              {u?.isLocal
                ? onRenameSelf
                  ? " (You · click to rename)"
                  : " (You)"
                : onToggleFollowPeer
                ? isFollowed
                  ? " · Following (click to stop)"
                  : " · Click to follow"
                : ""}
              {/* Triangle pointer */}
              <div style={{
                position: "absolute",
                top: "-4px",
                left: "50%",
                transform: "translateX(-50%)",
                width: 0,
                height: 0,
                borderLeft: "4px solid transparent",
                borderRight: "4px solid transparent",
                borderBottom: "4px solid #1f2937"
              }} />
            </div>
          )}

          {u?.isLocal && editingSelf && onRenameSelf && (
            <form
              className="self-rename-popover"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault()
                const trimmed = draftName.trim()
                if (trimmed) {
                  onRenameSelf(trimmed)
                }
                setEditingSelf(false)
              }}
            >
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Your display name"
                aria-label="Your display name"
                maxLength={40}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation()
                    setEditingSelf(false)
                  }
                }}
              />
              <button type="submit">Save</button>
            </form>
          )}
        </div>
        )
      })}
      {typingNames.length > 0 && (
        <span
          className="typing-indicator-pill"
          role="status"
          aria-live="polite"
          style={{
            marginLeft: "0.45rem",
            padding: "0.2rem 0.65rem",
            borderRadius: "999px",
            background: "rgba(5, 150, 105, 0.12)",
            color: "#047857",
            fontSize: "0.78rem",
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}
        >
          {formatTypingLabel(typingNames)}
        </span>
      )}
    </div>
  )
}