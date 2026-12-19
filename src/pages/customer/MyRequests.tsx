import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  MapPin,
  Eye,
  XCircle,
  RotateCcw,
  Phone,
  CreditCard,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  WifiOff,
  MessageCircle,
  Navigation,
  Car,
  X,
} from 'lucide-react'
import { customerApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getSocket } from '../../lib/socket'
import { playAlertSound } from '../../lib/notify'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import CustomerLocationTracker from '../../components/CustomerLocationTracker'
import CallModal from '../../components/CallModal'
import RequestMap from '../../components/RequestMap'

const statusColor = (s: string) => {
  const map: Record<
    string,
    'yellow' | 'blue' | 'purple' | 'green' | 'red' | 'gray'
  > = {
    pending: 'yellow',
    taken: 'blue',
    processing: 'purple',
    paid: 'green',
    cancelled: 'red',
  }
  return map[s] || 'gray'
}

interface ModalState {
  open: boolean
  type: 'success' | 'error'
  title: string
  message: string
}

type LiveState = 'connecting' | 'live' | 'offline'

function parseLatLng(location?: string): { lat: number; lng: number } | null {
  if (!location) return null
  const parts = location.split(',').map((p) => Number(p.trim()))
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return { lat: parts[0], lng: parts[1] }
  }
  return null
}

export default function MyRequests() {
  const nav = useNavigate()
  const { user } = useAuth()
  const { pushToast } = useToast()

  const [requests, setRequests] = useState<ApiRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [liveState, setLiveState] = useState<LiveState>('connecting')

  const [selected, setSelected] = useState<ApiRequest | null>(null)
  const [trackingRequest, setTrackingRequest] = useState<ApiRequest | null>(null)
  const [callTarget, setCallTarget] = useState<ApiRequest | null>(null)

  const [cancelling, setCancelling] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalState>({
    open: false,
    type: 'success',
    title: '',
    message: '',
  })

  // Track previous status per request so we can detect "became taken"
  const prevStatusRef = useRef<Map<string, string>>(new Map())
  // Track which requests already showed the "taken" toast so we don't repeat
  const toastsShownRef = useRef<Set<string>>(new Set())

  // ── 1. Initial REST load ──────────────────────────────────────
  useEffect(() => {
    if (!user) {
      setLoading(false)
      return
    }
    let cancelled = false
    customerApi
      .listRequests(user.userId)
      .then((rows) => {
        if (!cancelled) {
          setRequests(rows)
          // Seed prevStatus so we don't toast on existing state
          rows.forEach((r) => prevStatusRef.current.set(r.id, r.status))
        }
      })
      .catch((e) => console.error('[MyRequests] initial load failed:', e))
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.userId])

  // ── 2. Realtime via Socket.IO ─────────────────────────────────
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
      const rows = payload.requests || []
      setRequests(rows)
      setLoading(false)
      // Update prevStatus to reflect the new snapshot
      rows.forEach((r) => prevStatusRef.current.set(r.id, r.status))
    }

    const onUpdated = (r: ApiRequest) => {
      const prevStatus = prevStatusRef.current.get(r.id)
      const justBecameTaken =
        prevStatus !== 'taken' && r.status === 'taken' && !toastsShownRef.current.has(r.id)

      if (justBecameTaken) {
        toastsShownRef.current.add(r.id)
        const techName = r.technicianName?.trim() || 'A technician'

        // 🔊 Sound alert
        playAlertSound()

        // 🟢 Green toast — top of screen
        pushToast({
          type: 'success',
          title: `${techName} is coming to fix your ${r.vehicleName || 'vehicle'}`,
          message: r.technicianPhone
            ? `They accepted your request and are on the way. Contact: ${r.technicianPhone}`
            : 'They accepted your request and are on the way.',
          duration: 8000,
        })
      }

      // Save the new status for next comparison
      prevStatusRef.current.set(r.id, r.status)

      // Update list + tracking modal
      setRequests((prev) =>
        prev.map((x) => (x.id === r.id ? { ...x, ...r } : x)),
      )
      setTrackingRequest((prev) =>
        prev && prev.id === r.id ? { ...prev, ...r } : prev,
      )
    }

    const onNew = (r: ApiRequest) => {
      prevStatusRef.current.set(r.id, r.status)
      setRequests((prev) => {
        if (prev.some((x) => x.id === r.id)) return prev
        return [r, ...prev]
      })
    }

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
  }, [user?.userId, pushToast])

  // ── 3. Realtime technician location for the tracking modal ────
  useEffect(() => {
    if (!trackingRequest?.id || !user?.userId) return
    const socket = getSocket()
    const rid = trackingRequest.id

    socket.emit('req:join', { requestId: rid })

    const onTechLocation = (patch: {
      requestId?: string
      technicianLat?: number
      technicianLng?: number
      lat?: number
      lng?: number
    }) => {
      if (patch.requestId && patch.requestId !== rid) return
      setTrackingRequest((prev) => {
        if (!prev || prev.id !== rid) return prev
        return {
          ...prev,
          technicianLat:
            typeof patch.technicianLat === 'number'
              ? patch.technicianLat
              : typeof patch.lat === 'number'
                ? patch.lat
                : prev.technicianLat,
          technicianLng:
            typeof patch.technicianLng === 'number'
              ? patch.technicianLng
              : typeof patch.lng === 'number'
                ? patch.lng
                : prev.technicianLng,
        }
      })
    }

    socket.on('location:technician', onTechLocation)
    socket.on('location:customer', onTechLocation)

    return () => {
      socket.off('location:technician', onTechLocation)
      socket.off('location:customer', onTechLocation)
      socket.emit('req:leave', { requestId: rid })
    }
  }, [trackingRequest?.id, user?.userId])

  // ── 4. Close the tracking modal on Escape ─────────────────────
  useEffect(() => {
    if (!trackingRequest) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrackingRequest(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [trackingRequest])

  const stats = useMemo(() => {
    const active = requests.filter((r) =>
      ['pending', 'taken', 'processing'].includes(r.status),
    ).length
    const completed = requests.filter((r) => r.status === 'paid').length
    return { active, completed, total: requests.length }
  }, [requests])

  const cancel = async (id: string) => {
    setCancelling(id)
    try {
      await customerApi.cancelRequest(id)
      setRequests((prev) => prev.filter((r) => r.id !== id))
      setModal({
        open: true,
        type: 'success',
        title: 'Request cancelled',
        message: 'Your request has been cancelled. You can re-order it any time.',
      })
    } catch (e: unknown) {
      setModal({
        open: true,
        type: 'error',
        title: 'Could not cancel',
        message:
          e instanceof Error ? e.message : 'Something went wrong. Please try again.',
      })
    } finally {
      setCancelling(null)
    }
  }

  const badge = () => {
    if (liveState === 'live') {
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-green-50 text-green-700 ring-1 ring-green-200">
          <span className="w-2 h-2 rounded-full bg-green-500 pulse-dot" />
          Live
        </div>
      )
    }
    if (liveState === 'offline') {
      return (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-red-50 text-red-700 ring-1 ring-red-200">
          <WifiOff size={12} />
          Reconnecting
        </div>
      )
    }
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 ring-1 ring-slate-200">
        <Wifi size={12} />
        Connecting
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Requests</h1>
          <p className="text-slate-500 mt-1">
            Track and manage all your vehicle service requests in realtime.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {badge()}
          <Button onClick={() => nav('/customer/request/new')}>
            New Request
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Active</p>
          <p className="text-2xl font-bold text-slate-900">{stats.active}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Completed</p>
          <p className="text-2xl font-bold text-slate-900">{stats.completed}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total</p>
          <p className="text-2xl font-bold text-slate-900">{stats.total}</p>
        </Card>
      </div>

      {loading ? (
        <Card className="p-8 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 size={18} className="animate-spin" /> Loading requests
        </Card>
      ) : requests.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-slate-500">You have not made any requests yet.</p>
          <Button className="mt-4" onClick={() => nav('/customer/request/new')}>
            Create your first request
          </Button>
        </Card>
      ) : (
        <div className="grid gap-4">
          {requests.map((r) => {
            const customerCoords = parseLatLng(r.location)
            const techCoords =
              typeof r.technicianLat === 'number' &&
              typeof r.technicianLng === 'number'
                ? { lat: r.technicianLat, lng: r.technicianLng }
                : null

            return (
              <div key={r.id}>
                <CustomerLocationTracker requestId={r.id} status={r.status} />

                <Card className="p-5" hover>
                  <div className="flex flex-col lg:flex-row lg:items-start gap-4">
                    {r.vehiclePhoto ? (
                      <div className="w-full lg:w-32 h-32 shrink-0 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                        <img
                          src={r.vehiclePhoto}
                          alt="Vehicle"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-full lg:w-32 h-32 shrink-0 rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-slate-400">
                        <Car size={24} className="mb-1" />
                        <span className="text-[10px] uppercase font-semibold">
                          No Photo
                        </span>
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 mb-2">
                        <Badge color={statusColor(r.status)}>{r.status}</Badge>
                        <span className="text-xs text-slate-400">#{r.id}</span>
                      </div>
                      <h3 className="font-bold text-slate-900">
                        {r.problemType}
                      </h3>
                      <p className="text-sm text-slate-500 mt-1">
                        {r.vehicleName} {r.vehicleModel} • {r.plateNumber}
                      </p>
                      <div className="flex items-center gap-4 mt-3 text-xs text-slate-500 flex-wrap">
                        <span className="flex items-center gap-1">
                          <MapPin size={12} /> {r.location}
                        </span>
                        <span>{r.distance} km</span>
                        {r.technicianName && (
                          <span className="text-brand-600 font-semibold">
                            Tech: {r.technicianName}
                          </span>
                        )}
                      </div>

                      {(customerCoords || techCoords) && (
                        <div className="mt-4">
                          <RequestMap
                            customerLat={customerCoords?.lat}
                            customerLng={customerCoords?.lng}
                            technicianLat={techCoords?.lat}
                            technicianLng={techCoords?.lng}
                            customerName={r.customerName || 'You'}
                            technicianName={r.technicianName || 'Technician'}
                            height="220px"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 lg:flex-col lg:items-end shrink-0 lg:ml-4">
                      <div className="text-right">
                        <p className="text-xs text-slate-500">Estimated</p>
                        <p className="text-lg font-bold text-slate-900">
                          {(r.estimatedCost || 0).toLocaleString()} TZS
                        </p>
                      </div>
                      <div className="flex gap-2 flex-wrap justify-end">
                        {r.technicianName && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelected(r)}
                            >
                              <Eye size={14} /> View Tech
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-brand-600 border-brand-200 bg-brand-50 hover:bg-brand-100"
                              onClick={() => setTrackingRequest(r)}
                            >
                              <Navigation size={14} /> Track Live
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setCallTarget(r)}
                            >
                              <Phone size={14} /> Call
                            </Button>
                            <Button
                              size="sm"
                              className="bg-brand-600 hover:bg-brand-700 text-white inline-flex items-center gap-1.5"
                              onClick={() => nav(`/chat/${r.id}`)}
                            >
                              <MessageCircle size={14} /> Chat
                            </Button>
                          </>
                        )}

                        {r.status === 'taken' && (
                          <Button
                            size="sm"
                            onClick={() => nav(`/customer/payment/${r.id}`)}
                          >
                            <CreditCard size={14} /> Pay Now
                          </Button>
                        )}

                        {r.status === 'cancelled' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => nav('/customer/request/new')}
                          >
                            <RotateCcw size={14} /> Re-order
                          </Button>
                        ) : r.status !== 'paid' ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => cancel(r.id)}
                            disabled={cancelling === r.id}
                          >
                            {cancelling === r.id ? (
                              <>
                                <Loader2 size={14} className="animate-spin" />{' '}
                                Cancelling
                              </>
                            ) : (
                              <>
                                <XCircle size={14} /> Cancel
                              </>
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </Card>
              </div>
            )
          })}
        </div>
      )}

      {/* Technician Details Modal */}
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title="Technician Details"
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full gradient-brand text-white flex items-center justify-center font-bold text-xl">
                {selected.technicianName?.charAt(0) || '?'}
              </div>
              <div>
                <p className="font-bold text-slate-900">
                  {selected.technicianName || '—'}
                </p>
                <p className="text-sm text-slate-500">Verified Technician</p>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50">
                <Phone size={16} className="text-slate-400" />
                <span className="text-sm text-slate-700">
                  {selected.technicianPhone || '—'}
                </span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50">
                <MapPin size={16} className="text-slate-400" />
                <span className="text-sm text-slate-700">
                  {selected.technicianLocation || '—'}
                </span>
              </div>
            </div>
            <Button
              className="w-full bg-brand-600 hover:bg-brand-700 text-white inline-flex items-center justify-center gap-2"
              onClick={() => {
                const rid = selected.id
                setSelected(null)
                nav(`/chat/${rid}`)
              }}
            >
              <MessageCircle size={16} /> Chat with technician
            </Button>
          </div>
        )}
      </Modal>

      {/* ── Live Tracking Modal ─────────────────────────────────── */}
      {trackingRequest && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/70 flex items-center justify-center p-4"
          onClick={() => setTrackingRequest(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Live tracking"
        >
          <div
            className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header — prominent Close button */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  Live tracking —{' '}
                  {trackingRequest.technicianName || 'Technician'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Request #{trackingRequest.id}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setTrackingRequest(null)}
                aria-label="Close tracking"
              >
                <X size={16} /> Close
              </Button>
            </div>

            {/* Map */}
            <div className="p-4 overflow-y-auto">
              <RequestMap
                customerLat={parseLatLng(trackingRequest.location)?.lat}
                customerLng={parseLatLng(trackingRequest.location)?.lng}
                technicianLat={trackingRequest.technicianLat}
                technicianLng={trackingRequest.technicianLng}
                customerName={trackingRequest.customerName || 'You'}
                technicianName={
                  trackingRequest.technicianName || 'Technician'
                }
                height="500px"
                zoom={15}
              />
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setTrackingRequest(null)}
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Call Modal */}
      {callTarget && (
        <CallModal
          roomId={callTarget.id}
          role="caller"
          currentUserId={user?.userId || ''}
          onClose={() => setCallTarget(null)}
        />
      )}

      {/* Feedback Modal */}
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