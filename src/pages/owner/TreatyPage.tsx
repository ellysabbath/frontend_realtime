import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  Loader2,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { ownerApi } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { getSocket } from '../../lib/socket'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import Badge from '../../components/ui/Badge'
import Modal from '../../components/ui/Modal'

interface ModalState {
  open: boolean
  type: 'success' | 'error'
  title: string
  message: string
}

type LiveState = 'connecting' | 'live' | 'offline'

export default function TreatyPage() {
  const nav = useNavigate()
  const { user } = useAuth()

  const [step, setStep] = useState<'treaty' | 'payment' | 'done'>('treaty')
  const [method, setMethod] = useState('mpesa')
  const [reference, setReference] = useState('')
  const [garage, setGarage] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [liveState, setLiveState] = useState<LiveState>('connecting')
  const [uploadedFile, setUploadedFile] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const [modal, setModal] = useState<ModalState>({
    open: false,
    type: 'success',
    title: '',
    message: '',
  })

  // ── Initial load ─────────────────────────────────────────────
  const loadGarage = async (silent = false) => {
    if (!user) {
      setLoading(false)
      return
    }
    if (!silent) setLoading(true)
    try {
      const g = await ownerApi.me(user.userId)
      // ownerApi.me returns an array — take the most recent garage
      const garageRow = Array.isArray(g) ? g[0] : g
      setGarage(garageRow || null)
    } catch (err: any) {
      if (!silent) {
        setModal({
          open: true,
          type: 'error',
          title: 'No garage found',
          message:
            'You have not registered a garage yet. Please complete the registration form first.',
        })
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadGarage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId])

  // ── Realtime via Socket.IO ───────────────────────────────────
  useEffect(() => {
    if (!user?.userId) return
    const socket = getSocket()

    socket.emit('owner:watch', { userId: user.userId })

    const onConnect = () => {
      setLiveState('live')
      // Re-join + reload on reconnect (room membership is lost when disconnected)
      socket.emit('owner:watch', { userId: user.userId })
      loadGarage(true)
    }
    const onDisconnect = () => setLiveState('offline')
    const onConnectError = () => setLiveState('offline')

    if (socket.connected) setLiveState('live')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)

    // Admin approved / changed the garage status, treaty status, etc.
    const onGarageUpdated = (payload: any) => {
      if (!payload?.id) return
      setGarage((prev: any) => {
        // Only merge if it's the same garage this owner is viewing
        if (prev && prev.id !== payload.id) return prev
        return { ...(prev || {}), ...payload }
      })
    }

    // Admin approved the whole set of garages — refetch
    const onGarageApproved = (payload: { garageId: string; status: string }) => {
      if (!garage?.id || payload.garageId !== garage.id) return
      loadGarage(true)
    }

    // New treaty status submitted / approved
    const onTreatyUpdated = (payload: any) => {
      if (!garage?.id) return
      if (payload?.garageId && payload.garageId !== garage.id) return
      loadGarage(true)
    }

    socket.on('owner:garage-updated', onGarageUpdated)
    socket.on('owner:garage-approved', onGarageApproved)
    socket.on('owner:treaty-updated', onTreatyUpdated)
    socket.on('garage:updated', onGarageUpdated)
    socket.on('garage:approved', onGarageApproved)

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('owner:garage-updated', onGarageUpdated)
      socket.off('owner:garage-approved', onGarageApproved)
      socket.off('owner:treaty-updated', onTreatyUpdated)
      socket.off('garage:updated', onGarageUpdated)
      socket.off('garage:approved', onGarageApproved)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId, garage?.id])

  // ── Download the filled treaty PDF ───────────────────────────
  const handleDownload = async () => {
    if (!garage) return
    setDownloading(true)
    try {
      const blob = await ownerApi.downloadTreaty(garage.id)
      const url = window.URL.createObjectURL(blob as any)
      const a = document.createElement('a')
      a.href = url
      a.download = `tApp_Treaty_${garage.name?.replace(/\s+/g, '_') || 'Garage'}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
    } catch (e: any) {
      setModal({
        open: true,
        type: 'error',
        title: 'Download failed',
        message: e.message || 'Could not download the treaty PDF.',
      })
    } finally {
      setDownloading(false)
    }
  }

  // ── Upload signed treaty ─────────────────────────────────────
  const handleFilePick = () => {
    fileInputRef.current?.click()
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !garage) return

    if (file.type !== 'application/pdf') {
      setModal({
        open: true,
        type: 'error',
        title: 'Invalid file',
        message: 'Please upload a PDF file.',
      })
      return
    }

    setUploading(true)
    try {
      await ownerApi.uploadTreaty(garage.id, file)
      setUploadedFile(file.name)
      setModal({
        open: true,
        type: 'success',
        title: 'Treaty uploaded',
        message:
          'Your signed treaty has been submitted. It is now pending admin review.',
      })
      loadGarage(true)
    } catch (err: any) {
      setModal({
        open: true,
        type: 'error',
        title: 'Upload failed',
        message: err.message || 'Could not upload the treaty.',
      })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // ── Pay fee ──────────────────────────────────────────────────
  const payNow = async () => {
    if (!garage) {
      setModal({
        open: true,
        type: 'error',
        title: 'No garage',
        message: 'You need to register a garage first.',
      })
      return
    }
    if (method !== 'cash' && !reference.trim()) {
      setModal({
        open: true,
        type: 'error',
        title: 'Reference required',
        message: 'Please enter the M-PESA / Airtel Money reference number.',
      })
      return
    }

    setSubmitting(true)
    try {
      await ownerApi.payFee(
        garage.id,
        method,
        method === 'cash' ? '' : reference.trim(),
      )
      setStep('done')
    } catch (e: unknown) {
      setModal({
        open: true,
        type: 'error',
        title: 'Payment failed',
        message:
          e instanceof Error ? e.message : 'Something went wrong. Try again.',
      })
    } finally {
      setSubmitting(false)
    }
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

  // ── Loading ──────────────────────────────────────────────────
  if (loading && !garage) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-10 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 size={18} className="animate-spin" /> Loading your garage…
        </Card>
      </div>
    )
  }

  // ── No garage registered yet ────────────────────────────────
  if (!garage) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-10 text-center">
          <div className="w-16 h-16 rounded-full bg-yellow-50 text-yellow-600 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">
            No garage found
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            You haven't registered a garage yet. Please complete the
            registration form first, then return to activate it.
          </p>
          <Button onClick={() => nav('/owner/register')}>
            Register a Garage
          </Button>
        </Card>
      </div>
    )
  }

  // ── Payment submitted state ─────────────────────────────────
  if (step === 'done') {
    return (
      <div className="max-w-2xl mx-auto">
        <Card className="p-10 text-center">
          <div className="w-20 h-20 rounded-full bg-green-50 text-green-600 flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 size={40} />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 mb-3">
            Payment Submitted
          </h2>
          <p className="text-slate-600 mb-2">
            Your garage registration payment is under review.
          </p>
          <Badge color="yellow">Pending Admin Approval</Badge>
          <p className="text-sm text-slate-500 mt-6">
            Your Garage ID will be generated once approved. You'll be notified
            by SMS and email.
          </p>
        </Card>
      </div>
    )
  }

  const isActive = garage.status === 'active'

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Garage Treaty & Activation
          </h1>
          <p className="text-slate-500 mt-1">
            Download, sign, upload the treaty, then pay the activation fee.
          </p>
        </div>
        <div>{liveBadge()}</div>
      </div>

      <Card className="p-6 space-y-4">
        {/* Status banner */}
        <div
          className={`p-4 rounded-xl border flex gap-3 ${
            isActive
              ? 'bg-green-50 border-green-200'
              : 'bg-yellow-50 border-yellow-200'
          }`}
        >
          {isActive ? (
            <CheckCircle2
              size={20}
              className="text-green-600 shrink-0 mt-0.5"
            />
          ) : (
            <AlertTriangle
              size={20}
              className="text-yellow-600 shrink-0 mt-0.5"
            />
          )}
          <div>
            <p
              className={`text-sm font-semibold ${
                isActive ? 'text-green-800' : 'text-yellow-800'
              }`}
            >
              {isActive ? 'Garage Activated!' : 'Activation Fee Required'}
            </p>
            <p
              className={`text-xs mt-1 ${
                isActive ? 'text-green-700' : 'text-yellow-700'
              }`}
            >
              {isActive
                ? 'Your garage is live. Customers and technicians can now find you on tApp.'
                : 'Pay 50,000 TZS to activate your garage account after uploading the signed treaty.'}
            </p>
          </div>
        </div>

        {/* Garage summary */}
        <div className="p-4 rounded-xl bg-slate-50">
          <p className="text-xs text-slate-500 mb-1">Registered garage</p>
          <p className="text-sm font-semibold text-slate-900">
            {garage.name || 'Unnamed garage'}
          </p>
          <p className="text-xs text-slate-500">{garage.address || '—'}</p>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <Badge
              color={
                garage.status === 'active'
                  ? 'green'
                  : garage.status === 'pending'
                    ? 'yellow'
                    : 'red'
              }
            >
              {garage.status || 'pending'}
            </Badge>
            {garage.garageId && (
              <span className="text-xs font-mono font-semibold text-slate-700">
                ID: {garage.garageId}
              </span>
            )}
            {garage.treatyStatus && (
              <span className="text-xs text-slate-500">
                Treaty: <strong>{garage.treatyStatus}</strong>
              </span>
            )}
          </div>
        </div>

        {!isActive && (
          <>
            {step === 'treaty' && (
              <>
                <h2 className="font-bold text-slate-900">
                  Step 1: Treaty Document
                </h2>
                <div className="p-4 rounded-xl bg-slate-50 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-sm text-slate-600">
                      Filled Treaty Document
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleDownload}
                      disabled={downloading}
                    >
                      {downloading ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Download size={14} />
                      )}
                      {downloading ? 'Downloading' : 'Download'}
                    </Button>
                  </div>

                  {/* Hidden file input */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {/* Upload area */}
                  <button
                    type="button"
                    onClick={handleFilePick}
                    disabled={uploading}
                    className="w-full border-2 border-dashed border-slate-200 rounded-xl p-6 text-center hover:border-brand-300 hover:bg-white cursor-pointer transition-colors disabled:opacity-60"
                  >
                    {uploading ? (
                      <>
                        <Loader2
                          size={20}
                          className="mx-auto text-brand-600 mb-2 animate-spin"
                        />
                        <p className="text-sm text-slate-500">
                          Uploading treaty…
                        </p>
                      </>
                    ) : (
                      <>
                        <Upload
                          size={20}
                          className="mx-auto text-slate-400 mb-2"
                        />
                        <p className="text-sm text-slate-500">
                          {uploadedFile
                            ? `Uploaded: ${uploadedFile}`
                            : 'Click to upload signed & scanned treaty (PDF)'}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          Only PDF files accepted
                        </p>
                      </>
                    )}
                  </button>
                </div>

                <Button
                  className="w-full"
                  onClick={() => setStep('payment')}
                  disabled={uploading}
                >
                  Continue to Payment
                </Button>
              </>
            )}

            {step === 'payment' && (
              <>
                <h2 className="font-bold text-slate-900">
                  Step 2: Activation Payment
                </h2>
                <Input label="Amount" value="50,000 TZS" disabled />
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Payment Method
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[
                      { id: 'mpesa', label: 'M-PESA' },
                      { id: 'airtel', label: 'Airtel Money' },
                      { id: 'cash', label: 'Cash' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        className={`p-3 rounded-xl border-2 text-center text-sm font-semibold transition-all ${
                          method === m.id
                            ? 'border-brand-500 bg-brand-50 text-brand-700'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                {method !== 'cash' && (
                  <Input
                    label="Reference Number"
                    placeholder="Enter reference from M-PESA / Airtel Money"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                )}
                <Button
                  className="w-full"
                  onClick={payNow}
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Submitting
                    </>
                  ) : (
                    <>
                      <CreditCard size={16} /> Submit Payment
                    </>
                  )}
                </Button>
                <button
                  onClick={() => setStep('treaty')}
                  className="w-full text-sm text-slate-500 hover:text-slate-900"
                >
                  ← Back to treaty
                </button>
              </>
            )}
          </>
        )}
      </Card>

      {/* Modal */}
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