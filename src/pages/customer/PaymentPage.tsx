import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { customerApi, type ApiRequest } from '../../lib/api'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import {
  Check,
  Wallet,
  Banknote,
  Loader2,
  AlertTriangle,
  Coins,
  Copy,
  CheckCircle2,
  Phone,
  User,
  Info,
  Store,
} from 'lucide-react'

// Payment receiving accounts — Tanzania
const PAYMENT_ACCOUNTS = [
  {
    id: 'mpesa',
    label: 'M-PESA',
    number: '0769691384',
    holder: 'ELISHA SABAS MWANANJELA',
  },
  {
    id: 'airtel',
    label: 'Airtel Money',
    number: '0663272742',
    holder: 'ELISHA SABAS MWANANJELA',
  },
  {
    id: 'yaxx',
    label: 'Mixx by Yas (Yaxx)',
    number: '0702248243',
    holder: 'ELISHA SABAS MWANANJELA',
  },
]

export default function PaymentPage() {
  const { id } = useParams()
  const nav = useNavigate()
  const [request, setRequest] = useState<ApiRequest | null>(null)
  const [method, setMethod] = useState('mpesa')
  const [amount, setAmount] = useState<string>('')
  const [reference, setReference] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    customerApi
      .listRequests('')
      .then((rows) => {
        const r = rows.find((x) => x.id === id) || null
        setRequest(r)
        if (r && !amount) setAmount(String(r.estimatedCost ?? 0))
      })
      .catch(console.error)
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const methods = [
    { id: 'mpesa', label: 'M-PESA', icon: Wallet },
    { id: 'airtel', label: 'Airtel Money', icon: Wallet },
    { id: 'yaxx', label: 'Mixx by Yas', icon: Wallet },
    { id: 'cash', label: 'Cash', icon: Banknote },
  ]

  const { amt, commission, technicianPayout } = useMemo(() => {
    const a = Number(amount) || 0
    return {
      amt: a,
      commission: Number((a * 0.05).toFixed(2)),
      technicianPayout: Number((a * 0.95).toFixed(2)),
    }
  }, [amount])

  const activeAccount = PAYMENT_ACCOUNTS.find((a) => a.id === method)

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800)
    } catch {
      const el = document.createElement('textarea')
      el.value = text
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
      setCopied(key)
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800)
    }
  }

  const confirm = async () => {
    if (!id) return
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid amount greater than 0')
      return
    }
    if (method !== 'cash' && !reference.trim()) {
      setError('Enter the transaction reference number')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      await customerApi.pay(id, method, method === 'cash' ? '' : reference, amt)
      nav('/customer/requests')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Payment failed')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto flex items-center gap-2 text-slate-500">
        <Loader2 size={16} className="animate-spin" /> Loading…
      </div>
    )
  }
  if (!request) {
    return <p className="text-slate-500">Request not found.</p>
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Payment</h1>
        <p className="text-slate-500 mt-1">
          Send the amount to the account shown, then enter the reference number
          below. 5% goes to the platform, 95% to the technician.
        </p>
      </div>

      {/* ── Invoice details ─────────────────────────────────────── */}
      <Card className="p-6">
        <h2 className="text-lg font-bold text-slate-900 mb-4">
          Invoice Details
        </h2>
        <div className="space-y-3 text-sm">
          {[
            ['Order ID', `#${request.id}`],
            ['Customer', request.customerName],
            ['Phone', request.customerPhone],
            ['Location', request.location],
            ['Vehicle', `${request.vehicleName} ${request.vehicleModel}`],
            ['Problem', request.problemType],
          ].map(([k, v]) => (
            <div
              key={k}
              className="flex justify-between py-2 border-b border-slate-100 last:border-0"
            >
              <span className="text-slate-500">{k}</span>
              <span className="font-medium text-slate-900">{v}</span>
            </div>
          ))}
        </div>
      </Card>

      {/* ── Amount ──────────────────────────────────────────────── */}
      <Card className="p-6 space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Amount to Pay</h2>
        <Input
          label="Amount (TZS)"
          type="number"
          min="1"
          step="any"
          placeholder="Enter the amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <p className="text-xs text-slate-500 -mt-2">
          Suggested from your estimate:{' '}
          <span className="font-semibold text-slate-700">
            {(request.estimatedCost || 0).toLocaleString()} TZS
          </span>{' '}
          — you can change this.
        </p>

        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-slate-600">
              <Coins size={14} /> Amount you're paying
            </span>
            <span className="font-bold text-slate-900">
              {amt.toLocaleString()} TZS
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Technician payout (95%)</span>
            <span className="font-medium text-emerald-700">
              {technicianPayout.toLocaleString()} TZS
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Platform commission (5%)</span>
            <span className="font-medium text-amber-700">
              {commission.toLocaleString()} TZS
            </span>
          </div>
        </div>
      </Card>

      {/* ── Payment method picker ──────────────────────────────── */}
      <Card className="p-6">
        <h2 className="text-lg font-bold text-slate-900 mb-4">
          Payment Method
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {methods.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMethod(m.id)
                setError(null)
              }}
              className={`p-4 rounded-xl border-2 text-center transition-all ${
                method === m.id
                  ? 'border-brand-500 bg-brand-50'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <m.icon size={20} className="mx-auto mb-2 text-slate-700" />
              <p className="text-sm font-semibold text-slate-900">{m.label}</p>
            </button>
          ))}
        </div>

        {/* Payment account details */}
        {activeAccount && (
          <div className="mt-5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
            <div className="flex items-center gap-2">
              <Wallet size={14} className="text-emerald-700" />
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Send {amt.toLocaleString()} TZS to
              </p>
            </div>

            <div className="space-y-2">
              {/* Number */}
              <div className="flex items-center justify-between gap-2 bg-white rounded-lg p-3 border border-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <Phone size={16} className="text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase font-semibold text-slate-500">
                      {activeAccount.label} number
                    </p>
                    <p className="text-lg font-bold text-slate-900 tracking-wide">
                      {activeAccount.number}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyToClipboard(activeAccount.number, 'num')}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                  aria-label="Copy number"
                >
                  {copied === 'num' ? (
                    <>
                      <CheckCircle2 size={12} /> Copied
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copy
                    </>
                  )}
                </button>
              </div>

              {/* Holder name */}
              <div className="flex items-center justify-between gap-2 bg-white rounded-lg p-3 border border-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <User size={16} className="text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase font-semibold text-slate-500">
                      Account name
                    </p>
                    <p className="text-sm font-bold text-slate-900 tracking-wide">
                      {activeAccount.holder}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyToClipboard(activeAccount.holder, 'holder')}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 transition-colors"
                  aria-label="Copy name"
                >
                  {copied === 'holder' ? (
                    <>
                      <CheckCircle2 size={12} /> Copied
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-start gap-2 text-[11px] text-emerald-800 bg-emerald-100 rounded-lg p-2 leading-relaxed">
              <Info size={14} className="shrink-0 mt-0.5" />
              <span>
                After sending the money, you'll receive an SMS with a
                transaction ID (e.g.{' '}
                <span className="font-mono">QJ7X9K2L</span>). Enter that in the
                reference field below to confirm the payment.
              </span>
            </div>
          </div>
        )}

        {/* Reference field — only for mobile money */}
        {method !== 'cash' && (
          <div className="mt-4">
            <Input
              label="Transaction Reference Number"
              placeholder="e.g. QJ7X9K2L (from your SMS)"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
            <p className="text-xs text-slate-500 mt-1.5">
              Paste the reference you received after sending the money. This
              helps us confirm your payment.
            </p>
          </div>
        )}

        {method === 'cash' && (
          <div className="mt-4 flex items-start gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
            <Banknote size={16} className="shrink-0 mt-0.5" />
            <span>
              Pay the technician in cash directly. No reference required.
            </span>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => nav(-1)}
            disabled={submitting}
          >
            Back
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
                <Check size={16} /> Confirm payment of{' '}
                {amt.toLocaleString()} TZS
              </>
            )}
          </Button>
        </div>
      </Card>

      {/* ── All numbers card ─────────────────────────────────── */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-3">
          <Store size={18} className="text-slate-700" />
          <h2 className="text-lg font-bold text-slate-900">
            All Payment Numbers
          </h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">
          Send to any of these accounts. All accounts belong to the same
          recipient ({PAYMENT_ACCOUNTS[0].holder}).
        </p>
        <div className="space-y-2">
          {PAYMENT_ACCOUNTS.map((acc) => (
            <div
              key={acc.id}
              className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  <Wallet size={16} className="text-slate-700" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">{acc.label}</p>
                  <p className="text-base font-bold text-slate-900 tracking-wide">
                    {acc.number}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyToClipboard(acc.number, acc.id)}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-700 transition-colors"
              >
                {copied === acc.id ? (
                  <>
                    <CheckCircle2 size={12} /> Copied
                  </>
                ) : (
                  <>
                    <Copy size={12} /> Copy
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
          <p className="font-semibold mb-1 flex items-center gap-1.5">
            <User size={14} /> Recipient name (all numbers)
          </p>
          <p className="text-base font-bold tracking-wide">
            {PAYMENT_ACCOUNTS[0].holder}
          </p>
        </div>
      </Card>
    </div>
  )
}