import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { chatApi } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { getSocket } from '../lib/socket'
import {
  ArrowLeft,
  Send,
  Loader2,
  MessageCircle,
  Check,
  CheckCheck,
} from 'lucide-react'

interface Message {
  id: string
  text: string
  senderId: string
  senderName: string
  senderRole: 'customer' | 'technician'
  sentAt: number
  read?: boolean
}

// ── Timing constants ─────────────────────────────────────────────
const TYPING_TIMEOUT_MS = 2500   // local "stop typing" after last keystroke
const TYPING_DISPLAY_MS = 3500   // listener tolerance (must be > TIMEOUT)
const TYPING_REFRESH_MS = 900    // throttle heartbeat (must be < TIMEOUT)

const DEV = import.meta.env.DEV
const log = (...args: unknown[]) => {
  if (DEV) console.log('[chat]', ...args)
}

export default function ChatPage() {
  const { requestId } = useParams<{ requestId: string }>()
  const nav = useNavigate()
  const { user } = useAuth()

  // ── Stable identity ───────────────────────────────────────────
  const myId = useMemo<string | null>(() => {
    if (!user) return null
    const u = user as any
    return u.userId ?? u.id ?? u.uid ?? u._id ?? null
  }, [user])

  const myName = (user as any)?.fullName ?? (user as any)?.name ?? 'You'
  const myRole: 'customer' | 'technician' =
    (user as any)?.role === 'technician' ? 'technician' : 'customer'

  // ── State ─────────────────────────────────────────────────────
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typingUsers, setTypingUsers] = useState<string[]>([])

  // ── Refs ──────────────────────────────────────────────────────
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isTypingRef = useRef(false)
  const lastTypingSentRef = useRef(0)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const typingMapRef = useRef<Map<string, { name: string; ts: number }>>(new Map())

  // ══════════════════════════════════════════════════════════════
  // 1. Load history + subscribe to realtime chat
  // ══════════════════════════════════════════════════════════════
  useEffect(() => {
    if (!requestId || !myId) return

    const socket = getSocket()

    // Join the chat room
    socket.emit('chat:join', {
      requestId,
      userId: myId,
      name: myName,
      role: myRole,
    })

    // Load history from REST
    chatApi
      .messages(requestId)
      .then((list: any[]) => {
        const sorted = [...list].sort(
          (a, b) => (a.sentAt || 0) - (b.sentAt || 0),
        )
        setMessages(sorted)
      })
      .catch(() => {
        /* Socket will still deliver realtime messages */
      })

    // ── Realtime: new message ─────────────────────────────────
    const onMessage = (m: Message) => {
      setMessages((prev) => {
        // avoid duplicates
        if (prev.some((x) => x.id === m.id)) return prev
        return [...prev, m].sort((a, b) => (a.sentAt || 0) - (b.sentAt || 0))
      })

      // Mark as read if it came from the partner
      if (m.senderId !== myId && !m.read) {
        chatApi.markRead(requestId, myRole).catch(() => {})
        socket.emit('chat:read', { requestId, role: myRole })
      }
    }

    // ── Realtime: read receipts ───────────────────────────────
    const onRead = ({ role }: { role: 'customer' | 'technician' }) => {
      if (role === myRole) return // that's my own read action
      setMessages((prev) =>
        prev.map((m) =>
          m.senderId === myId ? { ...m, read: true } : m,
        ),
      )
    }

    // ── Realtime: typing indicators ───────────────────────────
    const recomputeTyping = () => {
      const now = Date.now()
      const active: string[] = []
      for (const [uid, info] of typingMapRef.current) {
        if (now - info.ts > TYPING_DISPLAY_MS) {
          typingMapRef.current.delete(uid)
        } else if (uid !== myId) {
          active.push(info.name)
        }
      }
      setTypingUsers(active)
    }

    const onTyping = ({ user: uid, name }: { user: string; name?: string }) => {
      if (!uid || uid === myId) return
      typingMapRef.current.set(uid, { name: name || uid, ts: Date.now() })
      recomputeTyping()
    }

    const onTypingStop = ({ user: uid }: { user: string }) => {
      if (!uid) return
      typingMapRef.current.delete(uid)
      recomputeTyping()
    }

    // ── Realtime: presence ────────────────────────────────────
    const onPresence = (p: { userId: string; name?: string; online: boolean }) => {
      log('presence', p)
    }

    socket.on('chat:message', onMessage)
    socket.on('chat:read', onRead)
    socket.on('chat:typing', onTyping)
    socket.on('chat:typing:stop', onTypingStop)
    socket.on('chat:presence', onPresence)

    // Periodically expire stale typing indicators
    const cleanup = setInterval(recomputeTyping, 1000)

    return () => {
      socket.off('chat:message', onMessage)
      socket.off('chat:read', onRead)
      socket.off('chat:typing', onTyping)
      socket.off('chat:typing:stop', onTypingStop)
      socket.off('chat:presence', onPresence)
      clearInterval(cleanup)
      // Stop typing when leaving
      if (isTypingRef.current) {
        socket.emit('chat:typing:stop', { requestId, userId: myId })
        isTypingRef.current = false
      }
    }
  }, [requestId, myId, myName, myRole])

  // ══════════════════════════════════════════════════════════════
  // 2. Typing — send via Socket.IO
  // ══════════════════════════════════════════════════════════════
  const sendTypingStart = () => {
    if (!requestId || !myId) return
    const now = Date.now()
    // throttle — don't spam the server
    if (now - lastTypingSentRef.current < TYPING_REFRESH_MS) return
    lastTypingSentRef.current = now
    const socket = getSocket()
    socket.emit('chat:typing', { requestId, userId: myId, name: myName })
  }

  const sendTypingStop = () => {
    if (!requestId || !myId) return
    lastTypingSentRef.current = 0
    const socket = getSocket()
    socket.emit('chat:typing:stop', { requestId, userId: myId })
  }

  const stopTyping = () => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = null
    }
    if (isTypingRef.current) {
      isTypingRef.current = false
      sendTypingStop()
    }
  }

  const handleInputChange = (value: string) => {
    setInput(value)

    if (value.trim().length > 0) {
      if (!isTypingRef.current) {
        isTypingRef.current = true
        lastTypingSentRef.current = 0
        sendTypingStart()
      }
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = setTimeout(() => stopTyping(), TYPING_TIMEOUT_MS)
    } else {
      stopTyping()
    }
  }

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
      if (isTypingRef.current) {
        const socket = getSocket()
        if (requestId && myId) {
          socket.emit('chat:typing:stop', { requestId, userId: myId })
        }
        isTypingRef.current = false
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, myId])

  // ══════════════════════════════════════════════════════════════
  // 3. Auto-scroll on new messages / typing
  // ══════════════════════════════════════════════════════════════
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, typingUsers.length])

  // ══════════════════════════════════════════════════════════════
  // 4. Send message via Socket.IO
  // ══════════════════════════════════════════════════════════════
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!input.trim() || sending || !requestId || !myId) return

    setSending(true)
    setError(null)
    stopTyping()

    const socket = getSocket()
    socket.emit('chat:message', {
      requestId,
      senderId: myId,
      senderName: myName,
      senderRole: myRole,
      text: input.trim(),
    })

    // Optimistic clear; server will echo via `chat:message` → onMessage
    setInput('')
    setSending(false)
  }

  // ── Group messages by date ────────────────────────────────────
  const grouped = useMemo(() => {
    return messages.reduce((acc, m) => {
      const date = new Date(m.sentAt || Date.now()).toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
      })
      if (!acc[date]) acc[date] = []
      acc[date].push(m)
      return acc
    }, {} as Record<string, Message[]>)
  }, [messages])

  const partnerName =
    messages.find((m) => m.senderId !== myId)?.senderName || 'Conversation'

  // ══════════════════════════════════════════════════════════════
  // Render — identical to the original
  // ══════════════════════════════════════════════════════════════
  return (
    <div className="max-w-3xl mx-auto">
      <button
        onClick={() => nav(-1)}
        className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={16} /> Back
      </button>

      <div className="bg-white rounded-3xl shadow-xl border border-slate-100 overflow-hidden flex flex-col h-[75vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-brand-50 to-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative">
              <div className="w-11 h-11 rounded-full gradient-brand text-white flex items-center justify-center font-bold">
                {partnerName.charAt(0).toUpperCase()}
              </div>
              <span
                className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white transition-colors ${
                  typingUsers.length > 0
                    ? 'bg-brand-500 animate-pulse'
                    : 'bg-slate-400'
                }`}
              />
            </div>
            <div className="min-w-0">
              <p className="font-bold text-slate-900 leading-tight truncate">
                {partnerName}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {typingUsers.length > 0 ? (
                  <span className="text-brand-600 font-semibold">
                    {typingUsers.length === 1
                      ? 'typing...'
                      : `${typingUsers.length} people typing...`}
                  </span>
                ) : (
                  'Request #' + (requestId?.slice(0, 8) ?? '')
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50 scrollbar-thin">
          {messages.length === 0 && typingUsers.length === 0 ? (
            <div className="flex flex-col items-center justify-center pt-16 text-center">
              <div className="w-14 h-14 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mb-3">
                <MessageCircle size={24} />
              </div>
              <p className="font-semibold text-slate-900">Start the conversation</p>
              <p className="text-sm text-slate-500 mt-1 max-w-xs">
                Say hello. Messages update in real time.
              </p>
            </div>
          ) : (
            Object.entries(grouped).map(([date, msgs]) => (
              <div key={date} className="space-y-3">
                <div className="flex items-center gap-2 justify-center">
                  <div className="h-px bg-slate-200 flex-1" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {date}
                  </span>
                  <div className="h-px bg-slate-200 flex-1" />
                </div>

                {msgs.map((m) => {
                  const mine = !!myId && m.senderId === myId
                  return (
                    <div
                      key={m.id}
                      className={`flex ${
                        mine ? 'justify-end' : 'justify-start'
                      } items-end gap-2`}
                    >
                      {!mine && (
                        <div className="w-8 h-8 rounded-full gradient-brand text-white flex items-center justify-center font-bold text-xs shrink-0">
                          {m.senderName?.charAt(0) || '?'}
                        </div>
                      )}
                      <div
                        className={`max-w-[75%] ${
                          mine ? 'items-end' : 'items-start'
                        } flex flex-col`}
                      >
                        {!mine && (
                          <p className="text-[10px] font-semibold text-slate-500 mb-1 ml-1">
                            {m.senderName || m.senderRole}
                          </p>
                        )}
                        <div
                          className={`rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                            mine
                              ? 'bg-brand-600 text-white rounded-br-sm'
                              : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">
                            {m.text}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 mt-1">
                          <p
                            className={`text-[10px] text-slate-400 ${
                              mine ? 'mr-1' : 'ml-1'
                            }`}
                          >
                            {m.sentAt
                              ? new Date(m.sentAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : ''}
                          </p>
                          {mine && (
                            <span className="text-[10px]">
                              {m.read ? (
                                <CheckCheck size={12} className="text-brand-500" />
                              ) : (
                                <Check size={12} className="text-slate-400" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            ))
          )}

          {/* Typing indicator (bubble) */}
          {typingUsers.length > 0 && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3 py-2 shadow-sm">
                <div className="flex gap-1 items-center h-4">
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-bounce" />
                </div>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="p-3 border-t border-slate-100 bg-white">
          {error && <p className="mb-2 text-xs text-red-500">{error}</p>}
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              value={input}
              onChange={(e) => handleInputChange(e.target.value)}
              placeholder="Type a message..."
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:bg-white transition-all"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="w-11 h-11 rounded-xl gradient-brand text-white flex items-center justify-center disabled:opacity-50 hover:opacity-90 transition-all"
            >
              {sending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Send size={16} />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}