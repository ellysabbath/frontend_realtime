import { useEffect, useMemo,  useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Plus,
  Trash2,
  Calendar,
  Tag,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  WifiOff,
  Store,
  RefreshCw,
  Wallet,
  PiggyBank,
} from 'lucide-react'
import { ownerApi, adminApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { getSocket } from '../../lib/socket'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { Input, Select, Textarea } from '../../components/ui/Input'
import Modal from '../../components/ui/Modal'

type LiveState = 'connecting' | 'live' | 'offline'

interface CostItem {
  id: string
  garageId: string
  category: string
  amount: number
  note?: string
  date: number
  createdAt?: number
}

interface ModalState {
  open: boolean
  type: 'success' | 'error'
  title: string
  message: string
}

// ── Helpers ────────────────────────────────────────────────────
const grossOf = (r: ApiRequest): number =>
  typeof (r as any).amount === 'number'
    ? (r as any).amount
    : r.estimatedCost || 0

const payoutOf = (r: ApiRequest): number =>
  typeof (r as any).technicianPayout === 'number'
    ? (r as any).technicianPayout
    : grossOf(r) * 0.95

const CATEGORIES = [
  { id: 'parts', label: 'Parts / Spares' },
  { id: 'fuel', label: 'Fuel / Transport' },
  { id: 'tools', label: 'Tools / Equipment' },
  { id: 'rent', label: 'Rent' },
  { id: 'salaries', label: 'Salaries / Wages' },
  { id: 'utilities', label: 'Utilities (water, power)' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'other', label: 'Other' },
]

export default function OwnerProfit() {
  const nav = useNavigate()
  const { user } = useAuth()

  const [garage, setGarage] = useState<any>(null)
  const [technicians, setTechnicians] = useState<any[]>([])
  const [requests, setRequests] = useState<ApiRequest[]>([])
  const [costs, setCosts] = useState<CostItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [liveState, setLiveState] = useState<LiveState>('connecting')

  // Add cost form
  const [showAddCost, setShowAddCost] = useState(false)
  const [costCategory, setCostCategory] = useState('parts')
  const [costAmount, setCostAmount] = useState('')
  const [costNote, setCostNote] = useState('')
  const [costDate, setCostDate] = useState<string>(
    new Date().toISOString().slice(0, 10),
  )
  const [savingCost, setSavingCost] = useState(false)

  // Delete cost
  const [deleteTarget, setDeleteTarget] = useState<CostItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [modal, setModal] = useState<ModalState>({
    open: false,
    type: 'success',
    title: '',
    message: '',
  })

  // ── Load owner garage + technicians + requests + costs ───────
  const loadAll = async (silent = false) => {
    if (!user?.userId) {
      setLoading(false)
      return
    }
    if (!silent) setLoading(true)
    try {
      // 1) owner's garages (array)
      const garagesRes = await ownerApi.me(user.userId)
      const myGarage = Array.isArray(garagesRes) ? garagesRes[0] : garagesRes
      setGarage(myGarage || null)

      if (!myGarage) return

      // 2) technicians of this owner
      const techs = await ownerApi
        .garageTechnicians(user.userId)
        .catch(() => [])
      setTechnicians(techs || [])

      // 3) all requests (we'll filter by technician id client-side)
      const reqs = await adminApi.requests().catch(() => [])
      setRequests(reqs || [])

      // 4) cost entries for this garage
      const costRows = await ownerApi
        .listCosts(myGarage.id)
        .catch(() => [])
      setCosts(costRows || [])
    } catch (e) {
      console.error('[OwnerProfit] load failed:', e)
      if (!silent) {
        setModal({
          open: true,
          type: 'error',
          title: 'Could not load data',
          message: e instanceof Error ? e.message : 'Unexpected error',
        })
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId])

  // ── Realtime ─────────────────────────────────────────────────
  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('notif:watch', { userId: user.userId })
    socket.emit('owner:watch', { userId: user.userId })

    const onConnect = () => {
      setLiveState('live')
      socket.emit('notif:watch', { userId: user.userId })
      socket.emit('owner:watch', { userId: user.userId })
      loadAll(true)
    }
    const onDisconnect = () => setLiveState('offline')
    const onConnectError = () => setLiveState('offline')

    if (socket.connected) setLiveState('live')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)

    // Request updated → revenue might change
    const onRequestUpdated = (r: ApiRequest) => {
      if (!r?.id) return
      setRequests((prev) => {
        const found = prev.some((x) => x.id === r.id)
        if (!found) return [r, ...prev]
        return prev.map((x) => (x.id === r.id ? { ...x, ...r } : x))
      })
    }

    // Cost created / deleted for this garage
    const onCostCreated = (c: CostItem) => {
      if (!c?.id || !garage?.id) return
      if (c.garageId !== garage.id) return
      setCosts((prev) => {
        if (prev.some((x) => x.id === c.id)) return prev
        return [c, ...prev]
      })
    }
    const onCostDeleted = (payload: { id: string }) => {
      if (!payload?.id) return
      setCosts((prev) => prev.filter((x) => x.id !== payload.id))
    }

    socket.on('request:updated', onRequestUpdated)
    socket.on('request:paid', onRequestUpdated)
    socket.on('owner:cost-created', onCostCreated)
    socket.on('owner:cost-deleted', onCostDeleted)

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('request:updated', onRequestUpdated)
      socket.off('request:paid', onRequestUpdated)
      socket.off('owner:cost-created', onCostCreated)
      socket.off('owner:cost-deleted', onCostDeleted)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId, garage?.id])

  // ── Derived: revenue from this garage's technicians' payouts ──
  const techIds = useMemo(
    () => new Set(technicians.map((t) => t.id)),
    [technicians],
  )

  const paidRequests = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.status === 'paid' &&
          (r as any).technicianId &&
          techIds.has((r as any).technicianId),
      ),
    [requests, techIds],
  )

  const revenue = useMemo(
    () => paidRequests.reduce((s, r) => s + payoutOf(r), 0),
    [paidRequests],
  )
  const gross = useMemo(
    () => paidRequests.reduce((s, r) => s + grossOf(r), 0),
    [paidRequests],
  )
  const platformCommission = useMemo(
    () => gross - revenue,
    [gross, revenue],
  )

  const totalCosts = useMemo(
    () => costs.reduce((s, c) => s + (c.amount || 0), 0),
    [costs],
  )

  const profit = revenue - totalCosts
  const isProfitPositive = profit >= 0

  // ── Costs grouped by category ────────────────────────────────
  const costsByCategory = useMemo(() => {
    const map: Record<string, number> = {}
    for (const c of costs) {
      map[c.category] = (map[c.category] || 0) + (c.amount || 0)
    }
    return Object.entries(map)
      .map(([id, amount]) => {
        const label = CATEGORIES.find((x) => x.id === id)?.label || id
        return { id, label, amount }
      })
      .sort((a, b) => b.amount - a.amount)
  }, [costs])

  // ── Add cost ─────────────────────────────────────────────────
  const addCost = async () => {
    if (!garage) return
    const amount = Number(costAmount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setModal({
        open: true,
        type: 'error',
        title: 'Invalid amount',
        message: 'Enter a valid amount greater than 0',
      })
      return
    }

    setSavingCost(true)
    try {
      const created = await ownerApi.createCost(garage.id, {
        category: costCategory,
        amount,
        note: costNote.trim(),
        date: new Date(costDate).getTime() || Date.now(),
      })
      setCosts((prev) => [created, ...prev])
      setShowAddCost(false)
      setCostAmount('')
      setCostNote('')
      setCostCategory('parts')
      setCostDate(new Date().toISOString().slice(0, 10))
      setModal({
        open: true,
        type: 'success',
        title: 'Cost recorded',
        message: `${amount.toLocaleString()} TZS · ${CATEGORIES.find((c) => c.id === costCategory)?.label || costCategory}`,
      })
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: 'Could not save cost',
        message: e instanceof Error ? e.message : 'Unexpected error',
      })
    } finally {
      setSavingCost(false)
    }
  }

  // ── Delete cost ──────────────────────────────────────────────
  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await ownerApi.deleteCost(deleteTarget.id)
      setCosts((prev) => prev.filter((c) => c.id !== deleteTarget.id))
      setDeleteTarget(null)
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: 'Could not delete cost',
        message: e instanceof Error ? e.message : 'Unexpected error',
      })
    } finally {
      setDeleting(false)
    }
  }

  const refresh = () => {
    setRefreshing(true)
    loadAll(true)
  }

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

  // ── Empty / loading states ───────────────────────────────────
  if (loading && !garage) {
    return (
      <div className="max-w-6xl mx-auto flex items-center justify-center py-16 gap-2 text-slate-500">
        <Loader2 size={16} className="animate-spin" /> Loading…
      </div>
    )
  }

  if (!garage) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-10 text-center">
          <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <Store size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">
            No garage registered
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            Register a garage first to see profit and cost tracking.
          </p>
          <Button onClick={() => nav('/owner/register')}>
            Register a Garage
          </Button>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Profit & Cost
          </h1>
          <p className="text-slate-500 mt-1">
            Track your garage revenue, record costs, and see live profit — for{' '}
            <strong className="text-slate-700">{garage.name}</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {liveBadge()}
          <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </Button>
        </div>
      </div>

      {/* ── Top 4 stats ────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Revenue */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Revenue
            </p>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-emerald-700 tracking-tight">
            {revenue.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            TZS · 95% of {paidRequests.length} paid {paidRequests.length === 1 ? 'job' : 'jobs'}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">
            {gross.toLocaleString()} gross · {platformCommission.toLocaleString()} platform
          </p>
        </Card>

        {/* Costs */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Costs
            </p>
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <TrendingDown size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-rose-700 tracking-tight">
            {totalCosts.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            TZS · {costs.length} {costs.length === 1 ? 'entry' : 'entries'}
          </p>
        </Card>

        {/* Profit */}
        <Card
          className={`p-5 ${
            isProfitPositive ? '' : 'border-rose-200 bg-rose-50/40'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Profit
            </p>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                isProfitPositive
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-rose-50 text-rose-600'
              }`}
            >
              <PiggyBank size={16} />
            </div>
          </div>
          <p
            className={`text-2xl font-black tracking-tight ${
              isProfitPositive ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {profit.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            TZS · {isProfitPositive ? 'profitable' : 'loss'}
          </p>
        </Card>

        {/* Margin */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Margin
            </p>
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <DollarSign size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 tracking-tight">
            {revenue > 0
              ? `${((profit / revenue) * 100).toFixed(1)}%`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Profit ÷ revenue</p>
        </Card>
      </div>

      {/* ── Costs section ──────────────────────────────────────── */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Cost list */}
        <Card className="lg:col-span-2 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Recorded costs
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every expense you've recorded for this garage
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => setShowAddCost(true)}
              className="inline-flex items-center gap-1.5"
            >
              <Plus size={14} /> Add cost
            </Button>
          </div>

          {costs.length === 0 ? (
            <div className="text-center py-10">
              <div className="w-14 h-14 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <Wallet size={22} />
              </div>
              <p className="text-slate-900 font-semibold">No costs yet</p>
              <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
                Record your first expense — parts, fuel, rent, salaries — to
                keep track of your garage's profitability.
              </p>
              <Button
                size="sm"
                className="mt-4 inline-flex items-center gap-1.5"
                onClick={() => setShowAddCost(true)}
              >
                <Plus size={14} /> Add first cost
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {costs
                .slice()
                .sort((a, b) => (b.date || 0) - (a.date || 0))
                .map((c) => {
                  const cat = CATEGORIES.find((x) => x.id === c.category)
                  return (
                    <div
                      key={c.id}
                      className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors"
                    >
                      <div className="w-9 h-9 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                        <Tag size={14} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {cat?.label || c.category}
                        </p>
                        <p className="text-xs text-slate-500 truncate flex items-center gap-1">
                          <Calendar size={11} />
                          {c.date
                            ? new Date(c.date).toLocaleDateString()
                            : '—'}
                          {c.note ? ` · ${c.note}` : ''}
                        </p>
                      </div>
                      <p className="text-sm font-bold text-rose-700 whitespace-nowrap">
                        {(c.amount || 0).toLocaleString()} TZS
                      </p>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(c)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        aria-label="Delete cost"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )
                })}
            </div>
          )}
        </Card>

        {/* Cost breakdown by category */}
        <Card className="p-6">
          <h2 className="text-lg font-bold text-slate-900 mb-4">
            Cost breakdown
          </h2>
          {costsByCategory.length === 0 ? (
            <p className="text-sm text-slate-500">
              No costs recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {costsByCategory.map((cat) => {
                const pct =
                  totalCosts > 0 ? (cat.amount / totalCosts) * 100 : 0
                return (
                  <div key={cat.id}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm text-slate-700">
                        {cat.label}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {cat.amount.toLocaleString()} TZS
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {pct.toFixed(1)}% of total costs
                    </p>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      </div>

      {/* ── Add cost modal ─────────────────────────────────────── */}
      <Modal
        open={showAddCost}
        onClose={() => setShowAddCost(false)}
        title="Record a cost"
      >
        <div className="space-y-4">
          <Select
            label="Category"
            options={CATEGORIES.map((c) => c.id)}
            value={costCategory}
            onChange={(e) => setCostCategory(e.target.value)}
          />
          <Input
            label="Amount (TZS)"
            type="number"
            min="1"
            step="any"
            placeholder="e.g. 25000"
            value={costAmount}
            onChange={(e) => setCostAmount(e.target.value)}
          />
          <Input
            label="Date"
            type="date"
            value={costDate}
            onChange={(e) => setCostDate(e.target.value)}
          />
          <Textarea
            label="Note (optional)"
            rows={2}
            placeholder="e.g. Brake pads for Toyota RAV4"
            value={costNote}
            onChange={(e) => setCostNote(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setShowAddCost(false)}
              disabled={savingCost}
            >
              Cancel
            </Button>
            <Button onClick={addCost} disabled={savingCost}>
              {savingCost ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Saving
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} /> Save cost
                </>
              )}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Delete cost modal ──────────────────────────────────── */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete cost"
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-red-50 text-red-600">
              <AlertTriangle size={22} />
            </div>
            <div>
              <p className="text-sm text-slate-700 leading-relaxed">
                Delete this cost entry?
              </p>
              {deleteTarget && (
                <p className="text-xs text-slate-500 mt-1">
                  {CATEGORIES.find((c) => c.id === deleteTarget.category)?.label}
                  {' · '}
                  {(deleteTarget.amount || 0).toLocaleString()} TZS
                  {deleteTarget.note ? ` · ${deleteTarget.note}` : ''}
                </p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={confirmDelete}
              disabled={deleting}
            >
              {deleting ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Deleting
                </>
              ) : (
                'Delete'
              )}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Feedback modal ─────────────────────────────────────── */}
      <Modal
        open={modal.open}
        onClose={() => setModal({ ...modal, open: false })}
        title={modal.title}
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                modal.type === 'success'
                  ? 'bg-green-50 text-green-600'
                  : 'bg-red-50 text-red-600'
              }`}
            >
              {modal.type === 'success' ? (
                <CheckCircle2 size={22} />
              ) : (
                <AlertTriangle size={22} />
              )}
            </div>
            <p className="text-sm text-slate-700 leading-relaxed pt-1">
              {modal.message}
            </p>
          </div>
          <div className="flex justify-end">
            <Button
              variant={modal.type === 'success' ? 'primary' : 'outline'}
              onClick={() => setModal({ ...modal, open: false })}
            >
              Got it
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}