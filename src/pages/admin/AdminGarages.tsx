import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Store,
  MapPin,
  Phone,
  Loader2,
  RefreshCw,
  Wifi,
  WifiOff,
  TrendingUp,
  User,
  Coins,
  Users,
} from 'lucide-react'
import { adminApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { getSocket } from '../../lib/socket'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'

type LiveState = 'connecting' | 'live' | 'offline'

// ── Helpers — read the split fields with 95% / 5% fallback ────
const grossOf = (r: ApiRequest): number =>
  typeof (r as any).amount === 'number'
    ? (r as any).amount
    : r.estimatedCost || 0

const payoutOf = (r: ApiRequest): number =>
  typeof (r as any).technicianPayout === 'number'
    ? (r as any).technicianPayout
    : grossOf(r) * 0.95

const commissionOf = (r: ApiRequest): number =>
  typeof (r as any).platformCommission === 'number'
    ? (r as any).platformCommission
    : grossOf(r) * 0.05

export default function AdminGarages() {
  const { user } = useAuth()

  const [garages, setGarages] = useState<any[]>([])
  const [technicians, setTechnicians] = useState<any[]>([])
  const [requests, setRequests] = useState<ApiRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [liveState, setLiveState] = useState<LiveState>('connecting')
  const [busyId, setBusyId] = useState<string | null>(null)

  const flashingRef = useRef<Set<string>>(new Set())
  const [flashId, setFlashId] = useState<string | null>(null)

  // ── REST load (garages + technicians + requests) ─────────────
  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [g, t, r] = await Promise.all([
        adminApi.garages(),
        adminApi.technicians(),
        adminApi.requests(),
      ])
      setGarages(g || [])
      setTechnicians(t || [])
      setRequests(r || [])
    } catch (e) {
      console.error('[AdminGarages] load failed:', e)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  // ── Realtime via Socket.IO ───────────────────────────────────
  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('notif:watch', { userId: user.userId })
    socket.emit('admin:watch')

    const onConnect = () => {
      setLiveState('live')
      socket.emit('admin:watch')
      socket.emit('notif:watch', { userId: user.userId })
      loadAll(true)
    }
    const onDisconnect = () => setLiveState('offline')
    const onConnectError = () => setLiveState('offline')

    if (socket.connected) setLiveState('live')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)

    // ── Request updates — the main driver of revenue changes ──
    const onRequestUpdated = (r: ApiRequest) => {
      if (!r?.id) return
      setRequests((prev) => {
        const found = prev.some((x) => x.id === r.id)
        if (!found) return [r, ...prev]
        return prev.map((x) => (x.id === r.id ? { ...x, ...r } : x))
      })
    }

    const onRequestPaid = (r: ApiRequest) => {
      if (!r?.id) return
      setRequests((prev) => {
        const found = prev.some((x) => x.id === r.id)
        if (!found) return [r, ...prev]
        return prev.map((x) => (x.id === r.id ? { ...x, ...r } : x))
      })
      // Which garage owns the technician of this request?
      const tech = technicians.find((t) => t.id === (r as any).technicianId)
      if (tech?.garage) {
        flash(`garage-${tech.garage}`)
      }
    }

    // ── Garage status changes from another admin tab ──────────
    const onGarageUpdated = (g: any) => {
      if (!g?.id) return
      setGarages((prev) => {
        const found = prev.some((x) => x.id === g.id)
        if (!found) return [g, ...prev]
        return prev.map((x) => (x.id === g.id ? { ...x, ...g } : x))
      })
      flash(g.id)
    }

    // ── New technician joins a garage → revenue scope changes ─
    const onTechnicianNew = (t: any) => {
      if (!t?.id) return
      setTechnicians((prev) => {
        if (prev.some((x) => x.id === t.id)) return prev
        return [t, ...prev]
      })
    }

    // ── New garage registered ─────────────────────────────────
    const onGarageNew = (g: any) => {
      if (!g?.id) return
      setGarages((prev) => {
        if (prev.some((x) => x.id === g.id)) return prev
        return [g, ...prev]
      })
      flash(g.id)
    }

    socket.on('request:updated', onRequestUpdated)
    socket.on('request:taken', onRequestUpdated)
    socket.on('request:paid', onRequestPaid)
    socket.on('admin:requests', (payload: { requests: ApiRequest[] }) => {
      if (Array.isArray(payload?.requests)) setRequests(payload.requests)
    })
    socket.on('garage:updated', onGarageUpdated)
    socket.on('garage:approved', (payload: any) => {
      if (payload?.garageId) {
        setGarages((prev) =>
          prev.map((x) =>
            x.id === payload.garageId
              ? { ...x, status: payload.status || 'active' }
              : x,
          ),
        )
        flash(payload.garageId)
      }
    })
    socket.on('technician:new', onTechnicianNew)
    socket.on('garage:new', onGarageNew)

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('request:updated', onRequestUpdated)
      socket.off('request:taken', onRequestUpdated)
      socket.off('request:paid', onRequestPaid)
      socket.off('technician:new', onTechnicianNew)
      socket.off('garage:new', onGarageNew)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId])

  // ── Flash helper ─────────────────────────────────────────────
  const flash = (id: string) => {
    if (flashingRef.current.has(id)) return
    flashingRef.current.add(id)
    setFlashId(id)
    setTimeout(() => {
      setFlashId((cur) => (cur === id ? null : cur))
      flashingRef.current.delete(id)
    }, 1500)
  }

  // ── Actions ──────────────────────────────────────────────────
  const approve = async (id: string) => {
    setBusyId(id)
    try {
      await adminApi.setGarageStatus(id, 'active')
      setGarages((prev) =>
        prev.map((g) => (g.id === id ? { ...g, status: 'active' } : g)),
      )
      flash(id)
    } catch (e) {
      console.error(e)
    } finally {
      setBusyId(null)
    }
  }

  const reject = async (id: string) => {
    setBusyId(id)
    try {
      await adminApi.setGarageStatus(id, 'suspended')
      setGarages((prev) =>
        prev.map((g) => (g.id === id ? { ...g, status: 'suspended' } : g)),
      )
      flash(id)
    } catch (e) {
      console.error(e)
    } finally {
      setBusyId(null)
    }
  }

  const manualRefresh = () => {
    setRefreshing(true)
    loadAll(true)
  }

  // ── Compute per-garage revenue from technician payouts ───────
  /**
   * For each garage:
   *   - Find all technicians whose `garage === garage.name`
   *   - Sum the `technicianPayout` of every paid request assigned to those technicians
   *   - Also count active technicians
   */
  const garagesWithRevenue = useMemo(() => {
    return garages.map((g) => {
      const garageTechs = technicians.filter(
        (t) =>
          t.garage === g.name ||
          (t.garage && g.name && t.garage.toLowerCase() === g.name.toLowerCase()),
      )
      const techIds = new Set(garageTechs.map((t) => t.id))

      // Requests where the technician belongs to this garage and status is paid
      const paidReqs = requests.filter(
        (r) =>
          r.status === 'paid' &&
          (r as any).technicianId &&
          techIds.has((r as any).technicianId),
      )

      const revenue = paidReqs.reduce((s, r) => s + payoutOf(r), 0)
      const gross = paidReqs.reduce((s, r) => s + grossOf(r), 0)
      const commission = paidReqs.reduce((s, r) => s + commissionOf(r), 0)

      const activeTechs = garageTechs.filter(
        (t) => t.status === 'active',
      ).length

      return {
        ...g,
        _technicianCount: garageTechs.length,
        _activeTechCount: activeTechs,
        _paidJobs: paidReqs.length,
        _revenue: revenue,       // ★ 95% paid to techs of this garage
        _gross: gross,            // Total paid by customers
        _commission: commission,  // 5% platform commission
      }
    })
  }, [garages, technicians, requests])

  // ── Live badge ───────────────────────────────────────────────
  const liveBadge = () => {
    if (liveState === 'live')
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-green-50 text-green-700 ring-1 ring-green-200">
          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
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

  // ── Aggregate stats across all garages ──────────────────────
  const totals = useMemo(() => {
    return garagesWithRevenue.reduce(
      (acc, g) => ({
        revenue: acc.revenue + g._revenue,
        gross: acc.gross + g._gross,
        commission: acc.commission + g._commission,
        paidJobs: acc.paidJobs + g._paidJobs,
      }),
      { revenue: 0, gross: 0, commission: 0, paidJobs: 0 },
    )
  }, [garagesWithRevenue])

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Garage Management
          </h1>
          <p className="text-slate-500 mt-1">
            Review, approve, and manage all garages — with realtime revenue from
            their technicians' paid jobs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {liveBadge()}
          <Button
            variant="outline"
            onClick={manualRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </Button>
        </div>
      </div>

      {/* ── Summary bar ──────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-1">
            <Users size={14} className="text-slate-500" />
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total garages
            </p>
          </div>
          <p className="text-2xl font-bold text-slate-900">
            {garages.length}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-1">
            <Coins size={14} className="text-emerald-600" />
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Garage revenue
            </p>
          </div>
          <p className="text-2xl font-bold text-emerald-700">
            {totals.revenue.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">TZS · 95% of jobs</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp size={14} className="text-slate-500" />
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Platform 5%
            </p>
          </div>
          <p className="text-2xl font-bold text-slate-900">
            {totals.commission.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">TZS commission</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-1">
            <Store size={14} className="text-slate-500" />
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Paid jobs
            </p>
          </div>
          <p className="text-2xl font-bold text-slate-900">
            {totals.paidJobs}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Across all garages
          </p>
        </Card>
      </div>

      {/* ── Garage cards ─────────────────────────────────────── */}
      {loading && garages.length === 0 ? (
        <Card className="p-8 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 size={18} className="animate-spin" /> Loading garages…
        </Card>
      ) : garages.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-slate-500">No garages registered yet.</p>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {garagesWithRevenue.map((g) => {
            const isFlashing = flashId === g.id
            const isBusy = busyId === g.id
            return (
              <Card
                key={g.id}
                className={`p-5 transition-colors ${
                  isFlashing ? 'bg-amber-50 border-amber-300' : ''
                }`}
                hover
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-11 h-11 rounded-xl gradient-brand text-white flex items-center justify-center">
                    <Store size={20} />
                  </div>
                  <Badge
                    color={
                      g.status === 'active'
                        ? 'green'
                        : g.status === 'pending'
                          ? 'yellow'
                          : 'red'
                    }
                  >
                    {g.status}
                  </Badge>
                </div>

                <h3 className="font-bold text-slate-900 truncate">
                  {g.name}
                </h3>
                <p className="text-sm text-slate-500 mt-1 truncate">
                  {g.ownerName}
                </p>

                <div className="mt-3 space-y-1.5 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <MapPin size={12} /> {g.address || '—'}
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone size={12} /> {g.primaryPhone || '—'}
                  </div>
                </div>

                {/* Revenue highlight — from technician payouts */}
                <div className="mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                      <Coins size={11} /> Garage revenue
                    </span>
                    <span className="text-[10px] text-emerald-600">
                      {g._paidJobs} paid {g._paidJobs === 1 ? 'job' : 'jobs'}
                    </span>
                  </div>
                  <p className="text-lg font-bold text-emerald-700 leading-tight">
                    {g._revenue.toLocaleString()} TZS
                  </p>
                  <p className="text-[10px] text-emerald-600 mt-0.5">
                    {g._gross.toLocaleString()} gross ·{' '}
                    {g._commission.toLocaleString()} platform 5%
                  </p>
                </div>

                {/* Technician + job count */}
                <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-2 text-center">
                  <div>
                    <p className="text-lg font-bold text-slate-900 flex items-center justify-center gap-1">
                      <User size={14} className="text-slate-400" />
                      {g._technicianCount}
                    </p>
                    <p className="text-xs text-slate-500">Technicians</p>
                    {g._activeTechCount > 0 && (
                      <p className="text-[10px] text-emerald-600 mt-0.5">
                        {g._activeTechCount} active
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-lg font-bold text-slate-900">
                      {g._paidJobs}
                    </p>
                    <p className="text-xs text-slate-500">Paid Jobs</p>
                  </div>
                </div>

                {g.status === 'pending' && (
                  <div className="mt-4 flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() => reject(g.id)}
                      disabled={isBusy}
                    >
                      {isBusy ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        'Reject'
                      )}
                    </Button>
                    <Button
                      size="sm"
                      className="flex-1"
                      onClick={() => approve(g.id)}
                      disabled={isBusy}
                    >
                      {isBusy ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        'Approve'
                      )}
                    </Button>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}