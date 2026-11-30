
import { useEffect, useState } from 'react'
import {
  MapPin,
  Loader2,
  X,
  Navigation,
  Crosshair,
  RefreshCw,
} from 'lucide-react'
import { locationApi } from '../lib/api'

interface Props {
  requestId: string | null
  customerName: string
  onClose: () => void
}

interface Location {
  lat: number
  lng: number
}

export default function LiveLocationModal({
  requestId,
  customerName,
  onClose,
}: Props) {
  const [loc, setLoc] = useState<Location | null>(null)
  const [myLoc, setMyLoc] = useState<Location | null>(null)
  const [loading, setLoading] = useState(false)
  const [locationError, setLocationError] = useState('')

  // 1. Fetch customer location every 2 seconds
  useEffect(() => {
    if (!requestId) return

    let isMounted = true

    const fetchLocation = async () => {
      if (!isMounted) return

      setLoading(true)

      try {
        const data = await locationApi.get(requestId)

        if (
          isMounted &&
          data &&
          typeof data.lat === 'number' &&
          typeof data.lng === 'number'
        ) {
          setLoc({
            lat: data.lat,
            lng: data.lng,
          })

          setLocationError('')
        }
      } catch (err) {
        if (isMounted && !loc) {
          setLocationError('Waiting for customer to share location...')
        }

        console.warn('Unable to fetch customer location:', err)
      } finally {
        if (isMounted) {
          setLoading(false)
        }
      }
    }

    void fetchLocation()

    const interval = setInterval(() => {
      void fetchLocation()
    }, 2000)

    return () => {
      isMounted = false
      clearInterval(interval)
    }
  }, [requestId])

  // 2. Get technician's current location
  useEffect(() => {
    if (!('geolocation' in navigator)) return

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMyLoc({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        })
      },
      (err) => {
        console.warn('Could not get technician location:', err)
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 5000,
      }
    )
  }, [])

  if (!requestId) return null

  // 3. Google Maps navigation URL
  const getGoogleMapsUrl = () => {
    if (!loc) return '#'

    if (myLoc) {
      return `https://www.google.com/maps/dir/?api=1&origin=${myLoc.lat},${myLoc.lng}&destination=${loc.lat},${loc.lng}&travelmode=driving`
    }

    return `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">

      {/* Background Overlay */}
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative w-full max-w-lg max-h-[95vh] overflow-y-auto rounded-2xl bg-white shadow-2xl animate-fade-in">

        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-100 bg-white p-4 sm:p-5">

          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-semibold text-slate-900">
              Track Customer Location
            </h3>

            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">

              <span className="truncate max-w-[140px]">
                {customerName || 'Customer'}
              </span>

              <span>•</span>

              {loc ? (
                <span className="flex items-center gap-1 font-semibold text-green-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse" />
                  Live
                </span>
              ) : loading ? (
                <span className="flex items-center gap-1 text-yellow-600">
                  <Loader2 size={12} className="animate-spin" />
                  Searching...
                </span>
              ) : (
                <span className="font-semibold text-yellow-600">
                  Waiting for GPS
                </span>
              )}

            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close location modal"
            className="shrink-0 rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100"
          >
            <X size={20} />
          </button>

        </div>

        {/* Modal Content */}
        <div className="p-3 sm:p-5">

          {/* Map Area */}
          <div className="relative h-64 sm:h-72 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">

            {/* Map Background */}
            <div
              className="absolute inset-0 opacity-40"
              style={{
                backgroundImage:
                  'radial-gradient(circle, #94a3b8 1px, transparent 1px)',
                backgroundSize: '24px 24px',
              }}
            />

            {loc ? (
              <div
                className="absolute transition-all duration-700 ease-out"
                style={{
                  left: `${((loc.lng + 180) / 360) * 100}%`,
                  top: `${((90 - loc.lat) / 180) * 100}%`,
                  transform: 'translate(-50%, -100%)',
                }}
              >
                <div className="relative">

                  <MapPin
                    className="fill-brand-100 text-brand-600 drop-shadow-md"
                    size={36}
                  />

                  <div className="absolute -bottom-1 left-1/2 h-1 w-4 -translate-x-1/2 rounded-full bg-black/20 blur-[2px]" />

                </div>
              </div>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center text-sm text-slate-500">

                {loading ? (
                  <Loader2
                    size={28}
                    className="mb-3 animate-spin text-brand-500"
                  />
                ) : (
                  <MapPin
                    size={30}
                    className="mb-3 text-slate-400"
                  />
                )}

                <p>
                  {loading
                    ? 'Fetching customer location...'
                    : locationError || 'Waiting for customer to share location...'}
                </p>

              </div>
            )}

          </div>

          {/* Location Information */}
          {loc && (
            <div className="mt-4 space-y-3">

              <div className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">

                <div className="flex min-w-0 items-center gap-2 font-mono text-xs sm:text-sm text-slate-700">
                  <MapPin size={16} className="shrink-0 text-slate-400" />

                  <span className="break-all">
                    {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                  </span>
                </div>

                {myLoc && (
                  <div className="flex shrink-0 items-center gap-1 text-xs text-green-600">
                    <Crosshair size={13} />
                    You are located
                  </div>
                )}

              </div>

              {/* Navigation Button */}
              <a
                href={getGoogleMapsUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm sm:text-base font-semibold text-white shadow-lg shadow-brand-500/30 transition-colors hover:bg-brand-700"
              >
                <Navigation size={18} className="fill-white" />
                Start Navigation
              </a>

            </div>
          )}

          {/* Refresh Indicator */}
          <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-400">
            <RefreshCw
              size={13}
              className={loading ? 'animate-spin' : ''}
            />
            Automatically updating location every 2 seconds
          </div>

        </div>
      </div>
    </div>
  )
}
