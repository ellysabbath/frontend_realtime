import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  MapPin,
  Clock,
  MessageCircle,
  Phone,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Car,
  Wifi,
  WifiOff,
  Navigation,
  X,
} from 'lucide-react'
import { technicianApi, type ApiRequest } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { getSocket } from '../../lib/socket'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import CallModal from '../../components/CallModal'
import RequestMap from '../../components/RequestMap'

interface ModalState {
  open: boolean
  type: 'success' | 'error'
  title: string
  message: string
}

type LiveState = 'connecting' | 'live' | 'offline'

interface Coords {
  lat: number
  lng: number
}

const statusColor = (s: string): 'yellow' | 'blue' | 'purple' | 'green' | 'red' | 'gray' => {
  if (s === 'pending') return 'yellow'
  if (s === 'taken') return 'blue'
  if (s === 'processing') return 'purple'
  if (s === 'paid') return 'green'
  if (s === 'cancelled') return 'red'
  return 'gray'
}

// Parse "lat, lng" string → { lat, lng } | null
function parseLatLng(location?: string): Coords | null {
  if (!location) return null
  const parts = location.split(',').map((p) => Number(p.trim()))
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return { lat: parts[0], lng: parts[1] }
  }
  return null
}

export default function MyJobs() {
  const nav = useNavigate()
  const { user } = useAuth()
  const [me, setMe] = useState<any>(null)
  const [jobs, setJobs] = useState<ApiRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [liveState, setLiveState] = useState<LiveState>('connecting')
  const [mapTarget, setMapTarget] = useState<ApiRequest | null>(null)
  const [callTarget, setCallTarget] = useState<ApiRequest | null>(null)

  // Technician's own location (for the map)
  const [coords, setCoords] = useState<Coords | null>(null)

  const [modal, setModal] = useState<ModalState>({
    open: false,
    type: 'success',
    title: '',
    message: '',
  })

  // ── Get technician's location once ────────────────────────────
  useEffect(() => {
    if (!('geolocation' in navigator)) return
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    )
  }, [])

  // ── Load technician profile + initial jobs (REST) ─────────────
  useEffect(() => {
    if (!user) return
    setLoading(true)
    technicianApi
      .me(user.userId)
      .then((tech) => {
        setMe(tech)
        return tech ? technicianApi.myJobs(tech.id) : []
      })
      .then((rows) => setJobs(rows || []))
      .catch(() =>
        setModal({
          open: true,
          type: 'error',
          title: 'Could not load jobs',
          message: 'Please try again.',
        }),
      )
      .finally(() => setLoading(false))
  }, [user?.userId])

  // ── Realtime via Socket.IO ────────────────────────────────────
  useEffect(() => {
    if (!user?.userId || !me?.id) return

    const socket = getSocket()

    const onConnect = () => setLiveState('live')
    const onDisconnect = () => setLiveState('offline')
    const onConnectError = () => setLiveState('offline')

    if (socket.connected) setLiveState('live')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)

    // Watch individual requests
    jobs.forEach((j) => socket.emit('req:join', { requestId: j.id }))

    const onUpdated = (r: ApiRequest) => {
      setJobs((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...r } : x)))
      setMapTarget((prev) => (prev && prev.id === r.id ? { ...prev, ...r } : prev))
    }

    const onPaid = (r: ApiRequest) => {
      setJobs((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...r } : x)))
      setMapTarget((prev) => (prev && prev.id === r.id ? { ...prev, ...r } : prev))
    }

    // Customer location updates while the Track modal is open
    const onCustomerLocation = (patch: {
      requestId?: string
      lat?: number
      lng?: number
    }) => {
      if (typeof patch.lat !== 'number' || typeof patch.lng !== 'number') return
      setMapTarget((prev) => {
        if (!prev) return prev
        if (patch.requestId && patch.requestId !== prev.id) return prev
        return { ...prev, location: `${patch.lat}, ${patch.lng}` }
      })
      // Also update the job's stored location so the card stays in sync
      if (patch.requestId) {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === patch.requestId
              ? { ...j, location: `${patch.lat}, ${patch.lng}` }
              : j,
          ),
        )
      }
    }

    socket.on('request:updated', onUpdated)
    socket.on('request:paid', onPaid)
    socket.on('location:customer', onCustomerLocation)

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('request:updated', onUpdated)
      socket.off('request:paid', onPaid)
      socket.off('location:customer', onCustomerLocation)
      jobs.forEach((j) => socket.emit('req:leave', { requestId: j.id }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId, me?.id])

  // ── Join the req room of the tracking target when opened ──────
  useEffect(() => {
    if (!mapTarget?.id || !user?.userId) return
    const socket = getSocket()
    socket.emit('req:join', { requestId: mapTarget.id })
    return () => {
      socket.emit('req:leave', { requestId: mapTarget.id })
    }
  }, [mapTarget?.id, user?.userId])

  // ── Push the technician's own location to the customer ────────
  // Every 15 seconds, PATCH the current coordinates to the backend
  // so the customer's Track Live map updates in realtime.
  useEffect(() => {
    if (!coords || jobs.length === 0) return

    const activeJobs = jobs.filter((j) =>
      ['taken', 'processing'].includes(j.status),
    )
    if (activeJobs.length === 0) return

    const push = () => {
      activeJobs.forEach((j) => {
        fetch(`${import.meta.env.VITE_API_URL}/api/technician/jobs/${j.id}/location/`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: coords.lat, lng: coords.lng }),
        }).catch(() => {})
      })
    }

    push()
    const t = setInterval(push, 15000)
    return () => clearInterval(t)
  }, [coords, jobs])

  const active = jobs.filter((j) => ['taken', 'processing'].includes(j.status))
  const completed = jobs.filter((j) => j.status === 'paid')

  const startJob = async (id: string) => {
    try {
      const { adminApi } = await import('../../lib/api')
      await adminApi.updateRequest(id, { status: 'processing' })
      setJobs((prev) =>
        prev.map((j) => (j.id === id ? { ...j, status: 'processing' } : j)),
      )
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: 'Could not start job',
        message: e instanceof Error ? e.message : 'Unexpected error',
      })
    }
  }

  const markPaid = async (id: string) => {
    try {
      const { adminApi } = await import('../../lib/api')
      await adminApi.updateRequest(id, { status: 'paid' })
      setJobs((prev) =>
        prev.map((j) => (j.id === id ? { ...j, status: 'paid' } : j)),
      )
    } catch (e) {
      setModal({
        open: true,
        type: 'error',
        title: 'Could not mark as paid',
        message: e instanceof Error ? e.message : 'Unexpected error',
      })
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
          <WifiOff size={12} /> Reconnecting
        </div>
      )
    }
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 ring-1 ring-slate-200">
        <Wifi size={12} /> Connecting
      </div>
    )
  }

  if (!user) {
    return (
      <Card className="p-8 text-center">
        <p className="text-slate-500">Please sign in.</p>
      </Card>
    )
  }

  if (!loading && !me) {
    return (
      <Card className="p-8 text-center">
        <p className="text-slate-700 font-semibold mb-2">Not a registered technician</p>
        <p className="text-sm text-slate-500 mb-4">
          Submit the technician application to accept and manage jobs.
        </p>
        <Button onClick={() => nav('/technician/register')}>Become a Technician</Button>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Jobs</h1>
          <p className="text-slate-500 mt-1">
            Requests you have accepted. Track location, chat, and manage payment — realtime.
          </p>
        </div>
        <div className="flex items-center gap-2">{badge()}</div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Active</p>
          <p className="text-2xl font-bold text-slate-900">{active.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Completed</p>
          <p className="text-2xl font-bold text-green-600">{completed.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total</p>
          <p className="text-2xl font-bold text-slate-900">{jobs.length}</p>
        </Card>
      </div>

      {loading ? (
        <Card className="p-8 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 size={18} className="animate-spin" /> Loading jobs
        </Card>
      ) : jobs.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-slate-500">No jobs yet. Accept a request to see it here.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {jobs.map((j) => {
            const customerCoords = parseLatLng(j.location)
            const techCoords =
              typeof j.technicianLat === 'number' &&
              typeof j.technicianLng === 'number'
                ? { lat: j.technicianLat, lng: j.technicianLng }
                : coords

            return (
              <Card key={j.id} className="p-5" hover>
                <div className="flex flex-col lg:flex-row lg:items-start gap-4">
                  {j.vehiclePhoto ? (
                    <div className="w-full lg:w-32 h-32 shrink-0 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                      <img
                        src={j.vehiclePhoto}
                        alt="Vehicle"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-full lg:w-32 h-32 shrink-0 rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-slate-400">
                      <Car size={24} className="mb-1" />
                      <span className="text-[10px] uppercase font-semibold">No Photo</span>
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-2">
                      <Badge color={statusColor(j.status)}>{j.status}</Badge>
                      <span className="text-xs text-slate-400">#{j.id}</span>
                    </div>
                    <h3 className="font-bold text-slate-900">{j.problemType}</h3>
                    <p className="text-sm text-slate-500 mt-1">
                      {j.vehicleName} {j.vehicleModel} • {j.plateNumber}
                    </p>
                    <div className="flex items-center gap-4 mt-3 text-xs text-slate-500 flex-wrap">
                      <span className="flex items-center gap-1">
                        <MapPin size={12} /> {j.location}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock size={12} /> {j.distance} km
                      </span>
                      <span className="flex items-center gap-1">
                        <Phone size={12} /> {j.customerPhone}
                      </span>
                    </div>

                    {/* Inline mini map */}
                    {(customerCoords || techCoords) && (
                      <div className="mt-4">
                        <RequestMap
                          customerLat={customerCoords?.lat}
                          customerLng={customerCoords?.lng}
                          technicianLat={techCoords?.lat}
                          technicianLng={techCoords?.lng}
                          customerName={j.customerName || 'Customer'}
                          technicianName={me?.fullName || 'You'}
                          height="220px"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0 lg:ml-4">
                    <p className="text-lg font-bold text-slate-900">
                      {(j.estimatedCost || 0).toLocaleString()} TZS
                    </p>
                    <div className="flex gap-2 flex-wrap justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-brand-600 border-brand-200 bg-brand-50 hover:bg-brand-100"
                        onClick={() => setMapTarget(j)}
                      >
                        <Navigation size={14} /> Track Customer
                      </Button>

                      <Button size="sm" variant="outline" onClick={() => setCallTarget(j)}>
                        <Phone size={14} /> Call
                      </Button>

                      <Button size="sm" onClick={() => nav(`/chat/${j.id}`)}>
                        <MessageCircle size={14} /> Chat
                      </Button>

                      {j.status === 'taken' && (
                        <Button size="sm" variant="primary" onClick={() => startJob(j.id)}>
                          <Car size={14} /> Start Job
                        </Button>
                      )}

                      {j.status === 'processing' && (
                        <Button size="sm" variant="primary" onClick={() => markPaid(j.id)}>
                          <CheckCircle2 size={14} /> Mark Paid
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* ── Track Customer — full-screen map modal ──────────────── */}
      {mapTarget && (
        <div className="fixed inset-0 z-[1000] bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Track customer — {mapTarget.customerName || 'Customer'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Request #{mapTarget.id} • {mapTarget.location}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMapTarget(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-4">
              {(() => {
                const c = parseLatLng(mapTarget.location)
                const t =
                  typeof mapTarget.technicianLat === 'number' &&
                  typeof mapTarget.technicianLng === 'number'
                    ? { lat: mapTarget.technicianLat, lng: mapTarget.technicianLng }
                    : coords
                return (
                  <RequestMap
                    customerLat={c?.lat}
                    customerLng={c?.lng}
                    technicianLat={t?.lat}
                    technicianLng={t?.lng}
                    customerName={mapTarget.customerName || 'Customer'}
                    technicianName={me?.fullName || 'You'}
                    height="500px"
                    zoom={15}
                  />
                )
              })()}
            </div>
            <div className="p-4 border-t border-slate-100 flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setCallTarget(mapTarget)}
              >
                <Phone size={14} /> Call customer
              </Button>
              <Button onClick={() => setMapTarget(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}

      {callTarget && (
        <CallModal
          roomId={callTarget.id}
          role="caller"
          currentUserId={user?.userId || ''}
          onClose={() => setCallTarget(null)}
        />
      )}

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