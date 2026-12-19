import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  MapPin,
  Clock,
  Phone,
  Car,
  Coins,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { technicianApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

const statusColor = (
  s: string,
): 'yellow' | 'blue' | 'purple' | 'green' | 'red' | 'gray' => {
  if (s === 'pending') return 'yellow'
  if (s === 'taken') return 'blue'
  if (s === 'processing') return 'purple'
  if (s === 'paid') return 'green'
  if (s === 'cancelled') return 'red'
  return 'gray'
}

export default function PayJob() {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  const { user } = useAuth()

  const [job, setJob] = useState<ApiRequest | null>(null)
  const [loading, setLoading] = useState(true)
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // ── Load the job from the technician's list ──────────────────
  useEffect(() => {
    if (!id || !user?.userId) return
    setLoading(true)
    technicianApi
      .me(user.userId)
      .then((tech) => {
        if (!tech) throw new Error('Not registered as technician')
        return technicianApi.myJobs(tech.id)
      })
      .then((rows) => {
        const found = rows.find((r) => r.id === id) || null
        setJob(found)
        if (found && !amount) {
          setAmount(String(found.estimatedCost ?? found.amount ?? 0))
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.userId])

  // ── Derived split ────────────────────────────────────────────
  const { amt, payout, commission } = useMemo(() => {
    const a = Number(amount) || 0
    return {
      amt: a,
      payout: Number((a * 0.95).toFixed(2)),
      commission: Number((a * 0.05).toFixed(2)),
    }
  }, [amount])

  // ── Confirm ──────────────────────────────────────────────────
  const confirm = async () => {
    if (!job) return
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid amount greater than 0')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      await technicianApi.markPaid(job.id, amt)
      // ★ Navigate to revenue after success
      nav('/technician/revenue', { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record payment')
    } finally {
      setSubmitting(false)
    }
  }

  // ── Loading / not found states ───────────────────────────────
  if (loading) {
    return (
      <div className="max-w-3xl mx-auto flex items-center gap-2 text-slate-500">
        <Loader2 size={16} className="animate-spin" /> Loading job…
      </div>
    )
  }

  if (!job) {
    return (
      <div className="max-w-3xl mx-auto">
        <Card className="p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle size={26} />
          </div>
          <p className="text-slate-900 font-semibold mb-1">Job not found</p>
          <p className="text-sm text-slate-500 mb-5">
            This job doesn't exist or isn't assigned to you.
          </p>
          <Button onClick={() => nav('/technician/jobs')}>
            <ArrowLeft size={14} /> Back to My Jobs
          </Button>
        </Card>
      </div>
    )
  }

  // Job must be in "processing" state to be marked paid
  if (job.status !== 'processing') {
    return (
      <div className="max-w-3xl mx-auto">
        <Card className="p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle size={26} />
          </div>
          <p className="text-slate-900 font-semibold mb-1">
            This job isn't ready to be paid
          </p>
          <p className="text-sm text-slate-500 mb-5">
            The job is currently <strong>{job.status}</strong>. Mark it as{' '}
            <strong>processing</strong> first from My Jobs.
          </p>
          <Button onClick={() => nav('/technician/jobs')}>
            <ArrowLeft size={14} /> Back to My Jobs
          </Button>
        </Card>
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <button
        onClick={() => nav(-1)}
        className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={16} /> Back
      </button>

      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Mark job as paid
        </h1>
        <p className="text-slate-500 mt-1">
          Enter the amount you charged. The platform takes 5% commission — you
          keep 95%.
        </p>
      </div>

      {/* ── Job summary ─────────────────────────────────────────── */}
      <Card className="p-6">
        <div className="flex items-start justify-between gap-3 mb-4">
          <h2 className="text-lg font-bold text-slate-900">Job details</h2>
          <Badge color={statusColor(job.status)}>{job.status}</Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="p-3 rounded-xl bg-slate-50">
            <p className="text-xs text-slate-400">Customer</p>
            <p className="text-slate-900 font-medium">
              {job.customerName || '—'}
            </p>
            <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
              <Phone size={11} /> {job.customerPhone || '—'}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-50">
            <p className="text-xs text-slate-400">Vehicle</p>
            <p className="text-slate-900 font-medium flex items-center gap-1.5">
              <Car size={14} /> {job.vehicleName} {job.vehicleModel}
            </p>
            <p className="text-xs text-slate-500">
              {job.plateNumber}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-50">
            <p className="text-xs text-slate-400">Problem</p>
            <p className="text-slate-900 font-medium">{job.problemType}</p>
            <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
              {job.problemDescription}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-50">
            <p className="text-xs text-slate-400">Location</p>
            <p className="text-slate-900 font-medium flex items-center gap-1">
              <MapPin size={12} /> {job.location}
            </p>
            <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
              <Clock size={11} /> {job.distance} km
            </p>
          </div>
        </div>
      </Card>

      {/* ── Amount entry ────────────────────────────────────────── */}
      <Card className="p-6 space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Service amount</h2>

        <Input
          label="Amount (TZS)"
          type="number"
          min="1"
          step="any"
          placeholder="Enter the amount you charged"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <p className="text-xs text-slate-500 -mt-2">
          Suggested from the request estimate:{' '}
          <span className="font-semibold text-slate-700">
            {(job.estimatedCost || 0).toLocaleString()} TZS
          </span>
        </p>

        {amt > 0 && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-600">
                <Coins size={14} /> Total customer payment
              </span>
              <span className="font-bold text-slate-900">
                {amt.toLocaleString()} TZS
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-emerald-700 font-medium">
                <Wallet size={14} /> You keep (95%)
              </span>
              <span className="font-bold text-emerald-700">
                {payout.toLocaleString()} TZS
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-amber-700 font-medium">
                <TrendingUp size={14} /> Platform commission (5%)
              </span>
              <span className="font-bold text-amber-700">
                {commission.toLocaleString()} TZS
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => nav(-1)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            className="flex-1"
            onClick={confirm}
            disabled={submitting || amt <= 0}
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="animate-spin" /> Processing…
              </>
            ) : (
              <>
                <CheckCircle2 size={16} /> Confirm Payment —{' '}
                {amt.toLocaleString()} TZS
              </>
            )}
          </Button>
        </div>
      </Card>

      {/* ── Info note ──────────────────────────────────────────── */}
      <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-sm text-sky-900 flex items-start gap-2">
        <TrendingUp size={16} className="shrink-0 mt-0.5 text-sky-600" />
        <div>
          <p className="font-semibold">What happens next?</p>
          <p className="text-xs text-sky-800 mt-1 leading-relaxed">
            The customer will be notified that the payment was recorded. Your
            payout ({payout.toLocaleString()} TZS) will appear in your{' '}
            <strong>Revenue</strong> page immediately. You'll be redirected
            there once you confirm.
          </p>
        </div>
      </div>
    </div>
  )
}