import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ClipboardList,
  DollarSign,
  Clock,
  CheckCircle,
  PlusCircle,
  ArrowRight,
  Wifi,
  WifiOff,
  MessageCircle,
  MapPin,
  Navigation,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { customerApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { getSocket } from '../../lib/socket'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'

const statusColor = (s: string) => {
  const map: Record<string, any> = {
    pending: 'yellow',
    taken: 'blue',
    processing: 'purple',
    paid: 'green',
    cancelled: 'red',
  }
  return map[s] || 'gray'
}

const statusDot: Record<string, string> = {
  pending: 'bg-amber-400',
  taken: 'bg-sky-500',
  processing: 'bg-violet-500',
  paid: 'bg-emerald-500',
  cancelled: 'bg-rose-500',
}

const statusRing: Record<string, string> = {
  pending: 'ring-amber-200 bg-amber-50',
  taken: 'ring-sky-200 bg-sky-50',
  processing: 'ring-violet-200 bg-violet-50',
  paid: 'ring-emerald-200 bg-emerald-50',
  cancelled: 'ring-rose-200 bg-rose-50',
}

type LiveState = 'connecting' | 'live' | 'offline'

export default function CustomerDashboard() {
  const nav = useNavigate()
  const { user } = useAuth()
  const [requests, setRequests] = useState<ApiRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [liveState, setLiveState] = useState<LiveState>('connecting')

  // ── Initial load ─────────────────────────────────────────────
  useEffect(() => {
    if (!user?.userId) {
      setLoading(false)
      return
    }
    let cancelled = false
    customerApi
      .listRequests(user.userId)
      .then((rows) => {
        if (!cancelled) setRequests(rows || [])
      })
      .catch((e) => console.error('[CustomerDashboard] load failed:', e))
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.userId])

  // ── Realtime ─────────────────────────────────────────────────
  useEffect(() => {
    if (!user?.userId) return

    const socket = getSocket()
    const cid = user.userId

    socket.emit('customer:watch', { customerId: cid })

    const onConnect = () => setLiveState('live')
    const onDisconnect = () => setLiveState('offline')
    const onConnectError = () => setLiveState('offline')

    if (socket.connected) setLiveState('live')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)

    const onList = (payload: { requests: ApiRequest[] }) => {
      setRequests(payload.requests || [])
      setLoading(false)
    }
    const onUpdated = (r: ApiRequest) =>
      setRequests((prev) =>
        prev.map((x) => (x.id === r.id ? { ...x, ...r } : x)),
      )
    const onNew = (r: ApiRequest) =>
      setRequests((prev) => {
        if (prev.some((x) => x.id === r.id)) return prev
        return [r, ...prev]
      })

    socket.on('customer:requests', onList)
    socket.on('request:updated', onUpdated)
    socket.on('request:taken', onUpdated)
    socket.on('request:paid', onUpdated)
    socket.on('requests:new', onNew)

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('customer:requests', onList)
      socket.off('request:updated', onUpdated)
      socket.off('request:taken', onUpdated)
      socket.off('request:paid', onUpdated)
      socket.off('requests:new', onNew)
    }
  }, [user?.userId])

  const stats = useMemo(() => {
    const active = requests.filter((r) =>
      ['pending', 'taken', 'processing'].includes(r.status),
    ).length
    const completed = requests.filter((r) => r.status === 'paid').length
    const total = requests.length
    const totalSpent = requests
      .filter((r) => r.status === 'paid')
      .reduce((sum, r) => sum + (r.estimatedCost || 0), 0)
    return { active, completed, total, totalSpent }
  }, [requests])

  const recentRequests = useMemo(
    () =>
      [...requests]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 6),
    [requests],
  )

  const activeTaken = useMemo(
    () =>
      requests.find(
        (r) =>
          ['taken', 'processing'].includes(r.status) && r.technicianName,
      ),
    [requests],
  )

  const liveBadge = () => {
    if (liveState === 'live')
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          Live
        </div>
      )
    if (liveState === 'offline')
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 ring-1 ring-rose-200">
          <WifiOff size={12} />
          Offline
        </div>
      )
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 ring-1 ring-slate-200">
        <Wifi size={12} />
        Connecting
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Welcome back, {user?.fullName?.split(' ')[0] || 'Guest'}
          </h1>
          <p className="text-slate-500 mt-1">
            Here's what's happening with your vehicle requests — in realtime.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {liveBadge()}
          <Button
            onClick={() => nav('/customer/request/new')}
            className="inline-flex items-center gap-2"
          >
            <PlusCircle size={16} /> New Request
          </Button>
        </div>
      </div>

      {/* ── "Technician on the way" banner ─────────────────────── */}
      {activeTaken && (
        <Card className="p-5 bg-white border border-slate-200">
          <div className="flex flex-col md:flex-row md:items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
              <Navigation size={22} />
            </div>

            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-sky-600">
                Technician on the way
              </p>
              <p className="text-lg font-bold text-slate-900 truncate mt-0.5">
                {activeTaken.technicianName} is coming to fix your{' '}
                {activeTaken.vehicleName || 'vehicle'}
              </p>
              <p className="text-sm text-slate-600 mt-1 truncate">
                {activeTaken.problemType} • {activeTaken.location}
              </p>
            </div>

            <div className="flex gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => nav(`/customer/chat/${activeTaken.id}`)}
              >
                <MessageCircle size={14} /> Chat
              </Button>
              <Button
                size="sm"
                onClick={() => nav('/customer/requests')}
              >
                <MapPin size={14} /> Track
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ── Stat grid — white cards, black text ────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Active"
          value={stats.active}
          icon={<Clock size={18} />}
          loading={loading}
          hint={
            stats.active > 0
              ? `${stats.active} in progress`
              : 'Nothing active'
          }
        />
        <StatTile
          label="Completed"
          value={stats.completed}
          icon={<CheckCircle size={18} />}
          loading={loading}
          hint={
            stats.completed > 0
              ? `${stats.completed} paid & closed`
              : 'None yet'
          }
        />
        <StatTile
          label="Total Requests"
          value={stats.total}
          icon={<ClipboardList size={18} />}
          loading={loading}
          hint="All time"
        />
        <StatTile
          label="Total Spent"
          value={`${stats.totalSpent.toLocaleString()} TZS`}
          icon={<DollarSign size={18} />}
          loading={loading}
          hint="On paid jobs"
        />
      </div>

      {/* ── Recent activity + side panels ──────────────────────── */}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-6 bg-white">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Recent Activity
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Your latest vehicle service requests
              </p>
            </div>
            <Link
              to="/customer/requests"
              className="text-sm text-brand-600 font-semibold flex items-center gap-1 hover:gap-2 transition-all"
            >
              View all <ArrowRight size={14} />
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="flex items-center gap-4 p-3 rounded-xl animate-pulse"
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-200 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 bg-slate-200 rounded w-1/3" />
                    <div className="h-2 bg-slate-100 rounded w-1/2" />
                  </div>
                  <div className="h-6 w-16 bg-slate-200 rounded-full" />
                </div>
              ))}
            </div>
          ) : recentRequests.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mb-4">
                <Sparkles size={28} />
              </div>
              <p className="text-slate-900 font-semibold">
                No requests yet
              </p>
              <p className="text-sm text-slate-500 mt-1 max-w-xs">
                Start by creating a request — we'll match you with a verified
                technician.
              </p>
              <Button
                className="mt-4 inline-flex items-center gap-2"
                onClick={() => nav('/customer/request/new')}
              >
                <PlusCircle size={16} /> Create your first request
              </Button>
            </div>
          ) : (
            <ol className="relative border-l-2 border-slate-100 ml-3 pl-6 space-y-4">
              {recentRequests.map((r) => {
                const dot = statusDot[r.status] || 'bg-slate-400'
                return (
                  <li key={r.id} className="relative">
                    <span
                      className={`absolute -left-[31px] top-3 w-4 h-4 rounded-full ${dot} ring-4 ring-white`}
                    />
                    <div
                      className="flex items-center gap-4 p-3 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
                      onClick={() => nav('/customer/requests')}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl ring-2 flex items-center justify-center font-bold text-sm shrink-0 text-slate-900 ${
                          statusRing[r.status] || 'bg-slate-50 ring-slate-200'
                        }`}
                      >
                        {r.vehicleName?.charAt(0) || '?'}
                      </div>

                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {r.problemType}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {r.vehicleName} {r.vehicleModel} • {r.location}
                        </p>
                        {r.technicianName && (
                          <p className="text-[11px] text-brand-600 font-semibold mt-0.5 truncate">
                            🛠 {r.technicianName}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <Badge color={statusColor(r.status)}>
                          {r.status}
                        </Badge>
                        <p className="text-xs text-slate-500 mt-1">
                          {(r.estimatedCost || 0).toLocaleString()} TZS
                        </p>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </Card>

        {/* Side panels */}
        <div className="space-y-4">
          <Card className="p-5 bg-white">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Quick actions
            </h3>
            <div className="space-y-2">
              <QuickAction
                icon={<PlusCircle size={16} />}
                label="New Request"
                description="Start a new service request"
                onClick={() => nav('/customer/request/new')}
              />
              <QuickAction
                icon={<ClipboardList size={16} />}
                label="My Requests"
                description="Track everything you've ordered"
                onClick={() => nav('/customer/requests')}
              />
              <QuickAction
                icon={<MessageCircle size={16} />}
                label="Chats"
                description="Talk with your technician"
                onClick={() => nav('/customer/requests')}
              />
            </div>
          </Card>

          <Card className="p-6 bg-white">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mb-4">
              <TrendingUp size={22} />
            </div>
            <h3 className="text-base font-bold text-slate-900 leading-tight">
              Save time — reorder a previous job
            </h3>
            <p className="text-sm text-slate-500 mt-2 leading-relaxed">
              Fixed the same issue before? Reorder it in one tap and your
              previous details are prefilled.
            </p>
            <Link to="/customer/requests">
              <Button
                variant="outline"
                className="w-full mt-5"
              >
                View past requests
              </Button>
            </Link>
          </Card>
        </div>
      </div>
    </div>
  )
}

// ────────────────────────────────────────────────────────────────
//  Sub-components
// ────────────────────────────────────────────────────────────────

function StatTile({
  label,
  value,
  icon,
  hint,
  loading,
}: {
  label: string
  value: number | string
  icon: React.ReactNode
  hint?: string
  loading: boolean
}) {
  return (
    <Card className="p-5 bg-white hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {label}
        </p>
        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
          {icon}
        </div>
      </div>
      <p className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
        {loading ? (
          <span className="inline-block w-20 h-7 bg-slate-100 rounded animate-pulse" />
        ) : (
          value
        )}
      </p>
      {hint && (
        <p className="text-xs text-slate-500 mt-1 truncate">{hint}</p>
      )}
    </Card>
  )
}

function QuickAction({
  icon,
  label,
  description,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors text-left group"
    >
      <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 group-hover:bg-brand-50 group-hover:text-brand-600 transition-colors">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="text-xs text-slate-500 truncate">{description}</p>
      </div>
      <ArrowRight
        size={16}
        className="text-slate-300 group-hover:text-brand-600 group-hover:translate-x-0.5 transition-all shrink-0"
      />
    </button>
  )
}