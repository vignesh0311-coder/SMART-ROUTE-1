import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';

export interface MapMarkerJunction {
  id: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
  status: 'none' | 'queued' | 'approaching' | 'cleared';
  direction?: string;
}

interface RouteMapProps {
  start?: { lat: number; lng: number; label: string } | null;
  hospital?: { lat: number; lng: number; name: string } | null;
  routeCoordinates?: [number, number][];
  junctions?: MapMarkerJunction[];
  isEmergencyActive?: boolean;
  heightPx?: number;
}

const TILE_PROVIDERS = {
  osm_proxy: {
    label: 'OpenStreetMap',
    url: '/api/tiles/{z}/{x}/{y}',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  esri: {
    label: 'Esri Street Map',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, HERE, Garmin, OpenStreetMap contributors',
  },
} as const;

function makeBadgeIcon(label: string, bg: string, border: string) {
  return L.divIcon({
    className: '',
    html: `<span style="display:inline-block;width:max-content;background:${bg};color:#ffffff;border:2px solid ${border};border-radius:4px;padding:2px 6px;font-size:11px;font-weight:700;line-height:1.2;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.35);transform:translate(-50%,-50%);">${label}</span>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function MapController({ points }: { points: [number, number][] }) {
  const map = useMap();

  const pointsKey = useMemo(
    () => points.map(([lat, lng]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join('|'),
    [points]
  );

  useEffect(() => {
    const t1 = setTimeout(() => map.invalidateSize(), 80);
    const t2 = setTimeout(() => map.invalidateSize(), 350);
    const onResize = () => map.invalidateSize();
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', onResize);
    };
  }, [map]);

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 13);
      return;
    }
    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
  }, [map, pointsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}

export function RouteMap({
  start,
  hospital,
  routeCoordinates = [],
  junctions = [],
  isEmergencyActive = false,
  heightPx = 460,
}: RouteMapProps) {
  const [provider, setProvider] = useState<'osm_proxy' | 'esri'>('osm_proxy');
  const [tileErrors, setTileErrors] = useState(0);

  const allPoints: [number, number][] = useMemo(
    () => [
      ...routeCoordinates,
      ...(start ? [[start.lat, start.lng] as [number, number]] : []),
      ...(hospital ? [[hospital.lat, hospital.lng] as [number, number]] : []),
      ...junctions.map((j): [number, number] => [j.lat, j.lng]),
    ],
    [routeCoordinates, start, hospital, junctions]
  );

  const defaultCenter: [number, number] = start ? [start.lat, start.lng] : [13.115, 80.195];

  const activeTile = TILE_PROVIDERS[provider];

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span>
          Map Layer: <strong className="text-slate-800">{activeTile.label}</strong>
          {tileErrors > 3 && (
            <span className="ml-2 text-amber-700">
              (Map tiles unreachable/offline — markers and route remain active)
            </span>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setTileErrors(0);
              setProvider('osm_proxy');
            }}
            className={`rounded px-2 py-0.5 font-medium ${
              provider === 'osm_proxy'
                ? 'bg-blue-700 text-white'
                : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            OpenStreetMap
          </button>
          <button
            type="button"
            onClick={() => {
              setTileErrors(0);
              setProvider('esri');
            }}
            className={`rounded px-2 py-0.5 font-medium ${
              provider === 'esri'
                ? 'bg-blue-700 text-white'
                : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            Esri Street Map
          </button>
        </div>
      </div>

      <div
        className="relative w-full overflow-hidden rounded border border-slate-300 bg-slate-100"
        style={{ height: `${heightPx}px`, minHeight: `${heightPx}px` }}
      >
        <MapContainer
          center={defaultCenter}
          zoom={12}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            key={provider}
            attribution={activeTile.attribution}
            url={activeTile.url}
            eventHandlers={{
              tileerror: () => {
                setTileErrors((c) => c + 1);
              },
            }}
          />

          <MapController points={allPoints} />

          {routeCoordinates.length >= 2 && (
            <Polyline
              positions={routeCoordinates}
              pathOptions={{
                color: isEmergencyActive ? '#b91c1c' : '#1d4ed8',
                weight: 5,
                opacity: 0.85,
              }}
            />
          )}

          {start && (
            <Marker
              position={[start.lat, start.lng]}
              icon={makeBadgeIcon('AMB', '#1d4ed8', '#ffffff')}
            >
              <Popup>
                <div className="text-xs">
                  <div className="font-bold text-slate-900">Ambulance Start</div>
                  <div className="text-slate-600">{start.label}</div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {start.lat.toFixed(5)}, {start.lng.toFixed(5)}
                  </div>
                </div>
              </Popup>
            </Marker>
          )}

          {hospital && (
            <Marker
              position={[hospital.lat, hospital.lng]}
              icon={makeBadgeIcon('H', '#0b1528', '#ffffff')}
            >
              <Popup>
                <div className="text-xs">
                  <div className="font-bold text-slate-900">Destination Hospital</div>
                  <div className="text-slate-600">{hospital.name}</div>
                </div>
              </Popup>
            </Marker>
          )}

          {junctions.map((j) => {
            const colors =
              j.status === 'approaching'
                ? { bg: '#b91c1c', border: '#fecaca' }
                : j.status === 'queued'
                ? { bg: '#b45309', border: '#fde68a' }
                : j.status === 'cleared'
                ? { bg: '#047857', border: '#a7f3d0' }
                : { bg: '#475569', border: '#e2e8f0' };

            return (
              <Marker
                key={j.id}
                position={[j.lat, j.lng]}
                icon={makeBadgeIcon(j.code, colors.bg, colors.border)}
              >
                <Popup>
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-slate-900">
                      {j.code} — {j.name}
                    </div>
                    <div>
                      Alert Status: <span className="font-semibold uppercase">{j.status}</span>
                    </div>
                    {j.direction && <div>Direction: {j.direction}</div>}
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
    </div>
  );
}
