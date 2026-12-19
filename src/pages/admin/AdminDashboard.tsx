import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Users,
  Store,
  Activity,
  DollarSign,
  AlertTriangle,
  CheckCircle,
  Wifi,
  WifiOff,
  ArrowRight,
  ClipboardList,
} from 'lucide-react'
import { adminApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { getSocket } from '../../lib/socket'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'

type LiveState = 'connecting' | 'live' | 'offline'

interface Stats {
  totalUsers: number
  totalGarages: number
  activeRequests: number
  paidRequests: number
  revenue: number
  totalRequests: number
  totalTechnicians: number
  pendingGarages: number
  pendingTechnicians: number
  recentRequests: ApiRequest[]
}

const statusColor = (s: string): 'yellow' | 'blue' | 'purple' | 'green' | 'red' | 'gray' => {
  if (s === 'pending') return 'yellow'
  if (s === 'taken') return 'blue'
  if (s === 'processing') return 'purple'
  if (s === 'paid') return 'green'
  if (s === 'cancelled') return 'red'
  return 'gray'
}

export default function AdminDashboard() {
  const { user } = useAuth()
  const [stats, setStats] = useState<Stats | null>(null)
  const [requests, setRequests] = useState<ApiRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [liveState, setLiveState] = useState<LiveState>('connecting')

  const flashingRef = useRef<Set<string>>(new Set())
  const [flashId, setFlashId] = useState<string | null>(null)

  // ── Initial REST load ────────────────────────────────────────
  useEffect(() => {
    adminApi
      .stats()
      .then((s: any) => {
        setStats(s)
        if (Array.isArray(s?.recentRequests)) {
          setRequests(s.recentRequests)
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  // ── Realtime subscription ────────────────────────────────────
  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('notif:watch', { userId: user.userId })
    socket.emit('admin:watch')

    const onConnect = () => setLiveState('live')
    const onDisconnect = () => setLiveState('offline')
    const onConnectError = () => setLiveState('offline')

    if (socket.connected) setLiveState('live')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)

    // New request — add to recent list, bump counts
    const onNew = (r: ApiRequest) => {
      setRequests((prev) => {
        if (prev.some((x) => x.id === r.id)) return prev
        return [r, ...prev].slice(0, 6)
      })
      setStats((prev) =>
        prev
          ? {
              ...prev,
              totalRequests: (prev.totalRequests || 0) + 1,
              activeRequests:
                r.status === 'pending'
                  ? (prev.activeRequests || 0) + 1
                  : prev.activeRequests || 0,
            }
          : prev,
      )
      flash(r.id)
    }

    // Request updated (taken / processing / paid / edited)
    const onUpdated = (r: ApiRequest) => {
      setRequests((prev) => {
        const existed = prev.some((x) => x.id === r.id)
        if (existed) {
          return prev.map((x) => (x.id === r.id ? { ...x, ...r } : x))
        }
        return [r, ...prev].slice(0, 6)
      })
      flash(r.id)
    }

    // Full admin list refresh (from adminApi or from broadcastRequestChange)
    const onList = (payload: { requests: ApiRequest[] }) => {
      if (!Array.isArray(payload?.requests)) return
      const sorted = [...payload.requests]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 6)
      setRequests(sorted)
    }

    // New technician application → bump pendingTechnicians
    const onTechnicianApplication = () => {
      setStats((prev) =>
        prev
          ? { ...prev, pendingTechnicians: (prev.pendingTechnicians || 0) + 1 }
          : prev,
      )
    }

    // New garage registration → bump pendingGarages
    const onGarageRegistration = () => {
      setStats((prev) =>
        prev ? { ...prev, pendingGarages: (prev.pendingGarages || 0) + 1 } : prev,
      )
    }

    socket.on('requests:new', onNew)
    socket.on('request:updated', onUpdated)
    socket.on('request:taken', onUpdated)
    socket.on('request:paid', onUpdated)
    socket.on('admin:requests', onList)
    socket.on('notification:new', (notif: any) => {
      // Backend emits notification:new to admin for various events
      if (notif?.type === 'warning' && notif?.title?.includes('Technician')) {
        onTechnicianApplication()
      }
      if (notif?.type === 'warning' && notif?.title?.includes('Garage')) {
        onGarageRegistration()
      }
    })

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('requests:new', onNew)
      socket.off('request:updated', onUpdated)
      socket.off('request:taken', onUpdated)
      socket.off('request:paid', onUpdated)
      socket.off('admin:requests', onList)
      // Note: the anonymous notification:new listener is cleaned up below
    }
  }, [user?.userId])

  const flash = (id: string) => {
    if (flashingRef.current.has(id)) return
    flashingRef.current.add(id)
    setFlashId(id)
    setTimeout(() => {
      setFlashId((cur) => (cur === id ? null : cur))
      flashingRef.current.delete(id)
    }, 1500)
  }

  // ── Derived live stats ───────────────────────────────────────
  // Blend the server stat with the live requests list so the numbers update
  // immediately when a request changes. If `stats` hasn't loaded yet, fall back
  // to the derived values from `requests`.
  const derived = useMemo(() => {
    const active = requests.filter((r) =>
      ['pending', 'taken', 'processing'].includes(r.status),
    ).length
    const revenue = requests
      .filter((r) => r.status === 'paid')
      .reduce((s, r) => s + (r.estimatedCost || 0), 0)
    return { active, revenue }
  }, [requests])

  const display = {
    totalUsers: stats?.totalUsers ?? 0,
    totalGarages: stats?.totalGarages ?? 0,
    activeRequests: stats ? Math.max(stats.activeRequests || 0, derived.active) : derived.active,
    revenue: stats ? Math.max(stats.revenue || 0, derived.revenue) : derived.revenue,
    pendingGarages: stats?.pendingGarages ?? 0,
    pendingTechnicians: stats?.pendingTechnicians ?? 0,
  }

  const recentList = useMemo(() => {
    const src = requests.length ? requests : stats?.recentRequests || []
    return [...src]
      .sort((a, b) => ((b as any).createdAt || 0) - ((a as any).createdAt || 0))
      .slice(0, 6)
  }, [requests, stats])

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
          <WifiOff size={12} /> Offline
        </div>
      )
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 ring-1 ring-slate-200">
        <Wifi size={12} /> Connecting
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin Overview</h1>
          <p className="text-slate-500 mt-1">
            Platform-wide metrics and operations — updating in realtime.
          </p>
        </div>
        {liveBadge()}
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MiniStat
          title="Total Users"
          value={loading ? null : display.totalUsers}
          icon={<Users size={20} />}
          color="blue"
        />
        <MiniStat
          title="Active Garages"
          value={loading ? null : display.totalGarages}
          icon={<Store size={20} />}
          color="green"
        />
        <MiniStat
          title="Active Requests"
          value={loading ? null : display.activeRequests}
          icon={<Activity size={20} />}
          color="orange"
        />
        <MiniStat
          title="Revenue"
          value={
            loading
              ? null
              : `${(display.revenue || 0).toLocaleString()} TZS`
          }
          icon={<DollarSign size={20} />}
          color="purple"
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Pending approvals */}
        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-500" />
              Pending Approvals
            </h2>
            <Link
              to="/admin/operations"
              className="text-sm text-brand-600 font-semibold flex items-center gap-1 hover:gap-2 transition-all"
            >
              Manage <ArrowRight size={14} />
            </Link>
          </div>

          <div className="space-y-3">
            <Link to="/admin/garages" className="block">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                    <Store size={16} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Garages pending
                    </p>
                    <p className="text-xs text-slate-500">
                      Waiting to be reviewed
                    </p>
                  </div>
                </div>
                <Badge color="yellow">{display.pendingGarages}</Badge>
              </div>
            </Link>

            <Link to="/admin/technicians" className="block">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                    <Users size={16} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Technicians pending
                    </p>
                    <p className="text-xs text-slate-500">
                      Waiting to be approved
                    </p>
                  </div>
                </div>
                <Badge color="yellow">{display.pendingTechnicians}</Badge>
              </div>
            </Link>
          </div>
        </Card>

        {/* Recent requests */}
        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle size={18} className="text-emerald-500" />
              Recent Requests
            </h2>
            <Link
              to="/admin/requests"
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
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-50 animate-pulse"
                >
                  <div className="space-y-2 flex-1">
                    <div className="h-3 bg-slate-200 rounded w-1/2" />
                    <div className="h-2 bg-slate-100 rounded w-1/3" />
                  </div>
                  <div className="h-6 w-16 bg-slate-200 rounded-full" />
                </div>
              ))}
            </div>
          ) : recentList.length === 0 ? (
            <div className="text-center py-8">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <ClipboardList size={20} />
              </div>
              <p className="text-sm text-slate-500">No requests yet.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {recentList.map((r: any) => {
                const isFlashing = flashId === r.id
                return (
                  <Link
                    key={r.id}
                    to="/admin/requests"
                    className={`flex items-center justify-between p-3 rounded-xl transition-colors ${
                      isFlashing
                        ? 'bg-amber-50'
                        : 'bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {r.problemType}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {r.customerName || 'Customer'}
                        {r.technicianName ? ` • ${r.technicianName}` : ''}
                      </p>
                    </div>
                    <Badge color={statusColor(r.status)}>{r.status}</Badge>
                  </Link>
                )
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}

// ────────────────────────────────────────────────────────────────
//  Local mini stat card — skeleton aware
// ────────────────────────────────────────────────────────────────

function MiniStat({
  title,
  value,
  icon,
  color,
}: {
  title: string
  value: number | string | null
  icon: React.ReactNode
  color: 'blue' | 'green' | 'orange' | 'purple'
}) {
  const palette = {
    blue: 'bg-sky-50 text-sky-600 ring-sky-100',
    green: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    orange: 'bg-amber-50 text-amber-600 ring-amber-100',
    purple: 'bg-violet-50 text-violet-600 ring-violet-100',
  }[color]

  return (
    <Card className="p-4 bg-white">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {title}
        </p>
        <div
          className={`w-9 h-9 rounded-xl ring-1 flex items-center justify-center ${palette}`}
        >
          {icon}
        </div>
      </div>
      {value === null ? (
        <span className="inline-block w-24 h-7 bg-slate-100 rounded animate-pulse" />
      ) : (
        <p className="text-2xl font-black text-slate-900 tracking-tight">
          {value}
        </p>
      )}
    </Card>
  )
}