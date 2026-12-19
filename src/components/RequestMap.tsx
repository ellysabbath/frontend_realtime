import { useEffect } from 'react'
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  LayersControl,
  useMap,
} from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// ── Custom icons ──────────────────────────────────────────────
const customerIcon = new L.Icon({
  iconUrl:
    'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png',
  shadowUrl:
    'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

const technicianIcon = new L.Icon({
  iconUrl:
    'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
  shadowUrl:
    'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

// ── Auto-fit to markers when they change ──────────────────────
function FitBounds({
  points,
}: {
  points: [number, number][]
}) {
  const map = useMap()

  useEffect(() => {
    if (points.length === 0) return
    if (points.length === 1) {
      map.setView(points[0], 15)
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40] })
    }
  }, [points, map])

  return null
}

export interface RequestMapProps {
  customerLat?: number | null
  customerLng?: number | null
  technicianLat?: number | null
  technicianLng?: number | null
  customerName?: string
  technicianName?: string
  height?: string
  /** Initial zoom when only one marker is present */
  zoom?: number
}

export default function RequestMap({
  customerLat,
  customerLng,
  technicianLat,
  technicianLng,
  customerName = 'Customer',
  technicianName = 'Technician',
  height = '400px',
  zoom = 13,
}: RequestMapProps) {
  const hasCustomer =
    typeof customerLat === 'number' && typeof customerLng === 'number'
  const hasTech =
    typeof technicianLat === 'number' && typeof technicianLng === 'number'

  // Build list of points for auto-fit
  const points: [number, number][] = []
  if (hasCustomer) points.push([customerLat!, customerLng!])
  if (hasTech) points.push([technicianLat!, technicianLng!])

  // Default center — Dar es Salaam if no markers
  const defaultCenter: [number, number] =
    points.length > 0 ? points[0] : [-6.7924, 39.2083]

  return (
    <div
      style={{ height, width: '100%', borderRadius: 16, overflow: 'hidden' }}
      className="border border-slate-200"
    >
      <MapContainer
        center={defaultCenter}
        zoom={zoom}
        style={{ height: '100%', width: '100%' }}
        scrollWheelZoom
      >
        {/* ── Layer switcher (Street / Satellite / Hybrid / Terrain) ── */}
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked name="Street">
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            />
          </LayersControl.BaseLayer>

          <LayersControl.BaseLayer name="Satellite">
            <TileLayer
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              attribution="Tiles &copy; Esri"
              maxZoom={19}
            />
          </LayersControl.BaseLayer>

          <LayersControl.BaseLayer name="Hybrid">
            <TileLayer
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              attribution="Tiles &copy; Esri"
              maxZoom={19}
            />
            {/* Label overlay on top */}
            <TileLayer
              url="https://stamen-tiles-{s}.a.ssl.fastly.net/toner-labels/{z}/{x}/{y}{r}.png"
              attribution="Labels &copy; Stamen"
              maxZoom={20}
            />
          </LayersControl.BaseLayer>

          <LayersControl.BaseLayer name="Terrain">
            <TileLayer
              url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://opentopomap.org">OpenTopoMap</a>'
              maxZoom={17}
            />
          </LayersControl.BaseLayer>
        </LayersControl>

        {hasCustomer && (
          <Marker
            position={[customerLat!, customerLng!]}
            icon={customerIcon}
          >
            <Popup>
              <strong>{customerName}</strong>
              <br />
              Customer location
            </Popup>
          </Marker>
        )}

        {hasTech && (
          <Marker position={[technicianLat!, technicianLng!]} icon={technicianIcon}>
            <Popup>
              <strong>{technicianName}</strong>
              <br />
              Technician location
            </Popup>
          </Marker>
        )}

        <FitBounds points={points} />
      </MapContainer>
    </div>
  )
}