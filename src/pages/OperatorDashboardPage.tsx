import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  Compass,
  Navigation,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  EmergencyJourney,
  Hospital,
  RouteCalculationResult,
} from '../../shared/types';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { RouteMap, type MapMarkerJunction } from '../components/RouteMap';
import { ConfirmModal } from '../components/ConfirmModal';

const TEST_LOCATIONS = [
  { label: 'J.N.N Institute of Engineering (Kannigaipair)', lat: 13.2688, lng: 79.997 },
  { label: 'Red Hills / Puzhal Toll Corridor', lat: 13.1955, lng: 80.181 },
  { label: 'Avadi Bus Terminus / CTH Road', lat: 13.1165, lng: 80.0985 },
  { label: 'Ambattur Industrial Estate Gate', lat: 13.0992, lng: 80.159 },
];

export function OperatorDashboardPage() {
  const { user } = useAuth();
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [ambulanceInfo, setAmbulanceInfo] = useState<{
    vehicleNumber: string;
    serviceName: string;
    operatingArea: string;
    driverName: string;
    status: string;
    isActive: boolean;
  } | null>(null);
  const [activeJourney, setActiveJourney] = useState<EmergencyJourney | null>(null);
  const [history, setHistory] = useState<EmergencyJourney[]>([]);

  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [startLat, setStartLat] = useState<number>(13.1955);
  const [startLng, setStartLng] = useState<number>(80.181);
  const [startLabel, setStartLabel] = useState<string>('Red Hills / Puzhal Toll Corridor');
  const [gpsStatus, setGpsStatus] = useState<string>('Using test corridor location (click Detect GPS for live location)');

  const [calculatedRoute, setCalculatedRoute] = useState<RouteCalculationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [calculating, setCalculating] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusBanner, setStatusBanner] = useState('');

  const [confirmStartOpen, setConfirmStartOpen] = useState(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  const isVerifiedOperator =
    user?.ambulanceStatus === 'approved' && user?.isActive === true;

  const loadOperatorState = useCallback(async (manual = false) => {
    if (!isVerifiedOperator) {
      setLoading(false);
      return;
    }
    try {
      if (manual) setRefreshing(true);
      setError('');
      const [hospRes, myRes] = await Promise.all([
        apiRequest<{ hospitals: Hospital[] }>('/api/hospitals'),
        apiRequest<{
          ambulance: {
            vehicleNumber: string;
            serviceName: string;
            operatingArea: string;
            driverName: string;
            status: string;
            isActive: boolean;
          };
          activeJourney: EmergencyJourney | null;
          history: EmergencyJourney[];
        }>('/api/emergencies/my'),
      ]);
      setHospitals(hospRes.hospitals);
      if (!selectedHospitalId && hospRes.hospitals.length > 0) {
        setSelectedHospitalId(hospRes.hospitals[1]?.id || hospRes.hospitals[0].id);
      }
      setAmbulanceInfo(myRes.ambulance);
      setActiveJourney(myRes.activeJourney);
      setHistory(myRes.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operator console.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isVerifiedOperator, selectedHospitalId]);

  useEffect(() => {
    void loadOperatorState();
  }, [loadOperatorState]);

  const detectGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Browser geolocation not supported. Using manual coordinates.');
      return;
    }
    setGpsStatus('Requesting GPS permission...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setStartLat(lat);
        setStartLng(lng);
        setStartLabel(`GPS Fix (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
        setGpsStatus(`Live GPS acquired (±${Math.round(pos.coords.accuracy)}m accuracy)`);

        if (activeJourney) {
          try {
            const res = await apiRequest<{
              journey: EmergencyJourney;
              autoClearedJunctionId: string | null;
            }>(`/api/emergencies/${activeJourney.id}/gps-update`, {
              method: 'POST',
              body: JSON.stringify({ lat, lng }),
            });
            setActiveJourney(res.journey);
            if (res.autoClearedJunctionId) {
              setStatusBanner('GPS proximity detected: passed junction cleared automatically.');
            }
          } catch {
            // Non-fatal
          }
        }
      },
      (err) => {
        setGpsStatus(`GPS unavailable (${err.message}). Select a manual test location below.`);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleCalculateRoute = async () => {
    if (!selectedHospitalId) return;
    setError('');
    setCalculating(true);
    try {
      const res = await apiRequest<{ route: RouteCalculationResult }>(
        '/api/emergencies/calculate-route',
        {
          method: 'POST',
          body: JSON.stringify({
            startLat: Number(startLat),
            startLng: Number(startLng),
            startLabel,
            hospitalId: selectedHospitalId,
          }),
        }
      );
      setCalculatedRoute(res.route);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to calculate route.');
    } finally {
      setCalculating(false);
    }
  };

  const handleStartEmergency = async () => {
    if (!selectedHospitalId) return;
    setActionBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ journey: EmergencyJourney }>('/api/emergencies/start', {
        method: 'POST',
        body: JSON.stringify({
          startLat: Number(startLat),
          startLng: Number(startLng),
          startLabel,
          hospitalId: selectedHospitalId,
        }),
      });
      setActiveJourney(res.journey);
      setCalculatedRoute(null);
      setConfirmStartOpen(false);
      setStatusBanner(`Emergency ${res.journey.journeyCode} started. Relevant route junctions notified.`);
      await loadOperatorState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start emergency.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePassJunction = async (junctionId: string) => {
    if (!activeJourney) return;
    setActionBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ journey: EmergencyJourney }>(
        `/api/emergencies/${activeJourney.id}/pass-junction`,
        {
          method: 'POST',
          body: JSON.stringify({ junctionId }),
        }
      );
      setActiveJourney(res.journey);
      setStatusBanner('Junction cleared and next route junction notified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update junction passage.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleEndEmergency = async () => {
    if (!activeJourney) return;
    setActionBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ journey: EmergencyJourney }>(
        `/api/emergencies/${activeJourney.id}/end`,
        { method: 'POST' }
      );
      setActiveJourney(null);
      setConfirmEndOpen(false);
      setStatusBanner(
        `Emergency ${res.journey.journeyCode} marked Completed. All junction alerts cleared.`
      );
      await loadOperatorState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end emergency.');
    } finally {
      setActionBusy(false);
    }
  };

  const mapProps = useMemo(() => {
    if (activeJourney) {
      const markers: MapMarkerJunction[] = activeJourney.junctionAlerts.map((a) => ({
        id: a.junctionId,
        code: a.junctionCode,
        name: a.junctionName,
        lat: a.lat,
        lng: a.lng,
        status: a.status === 'cancelled' ? 'none' : a.status,
        direction: a.direction,
      }));
      return {
        start: {
          lat: activeJourney.startLat,
          lng: activeJourney.startLng,
          label: activeJourney.startLabel,
        },
        hospital: {
          lat: activeJourney.hospitalLat,
          lng: activeJourney.hospitalLng,
          name: activeJourney.hospitalName,
        },
        routeCoordinates: activeJourney.routeCoordinates,
        junctions: markers,
        isEmergencyActive: true,
      };
    }

    if (calculatedRoute) {
      const markers: MapMarkerJunction[] = calculatedRoute.matchedJunctions.map((j) => ({
        id: j.junctionId,
        code: j.code,
        name: j.name,
        lat: j.lat,
        lng: j.lng,
        status: 'queued',
        direction: j.direction,
      }));
      return {
        start: {
          lat: calculatedRoute.startLat,
          lng: calculatedRoute.startLng,
          label: calculatedRoute.startLabel,
        },
        hospital: {
          lat: calculatedRoute.hospitalLat,
          lng: calculatedRoute.hospitalLng,
          name: calculatedRoute.hospitalName,
        },
        routeCoordinates: calculatedRoute.coordinates,
        junctions: markers,
        isEmergencyActive: false,
      };
    }

    const hosp = hospitals.find((h) => h.id === selectedHospitalId);
    return {
      start: { lat: Number(startLat), lng: Number(startLng), label: startLabel },
      hospital: hosp ? { lat: hosp.lat, lng: hosp.lng, name: hosp.name } : null,
      routeCoordinates: [] as [number, number][],
      junctions: [] as MapMarkerJunction[],
      isEmergencyActive: false,
    };
  }, [activeJourney, calculatedRoute, hospitals, selectedHospitalId, startLat, startLng, startLabel]);

  if (!isVerifiedOperator) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            {user?.ambulanceStatus === 'rejected' ? (
              <XCircle className="h-6 w-6 text-red-700" />
            ) : (
              <Clock className="h-6 w-6 text-amber-600" />
            )}
            <h1 className="text-xl font-bold text-navy-900">
              Emergency Controls Restricted
            </h1>
          </div>
          <p className="mt-3 text-sm text-slate-700">
            Vehicle <strong className="font-mono">{user?.vehicleNumber || 'N/A'}</strong> currently
            has status:{' '}
            <strong className="uppercase">
              {!user?.isActive ? 'DEACTIVATED' : user?.ambulanceStatus || 'PENDING'}
            </strong>
            .
          </p>
          {user?.rejectionReason && (
            <div className="mt-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <strong>Rejection Reason:</strong> {user.rejectionReason}
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Only approved and active ambulance operators can calculate emergency routes or send
            traffic junction alerts. Please contact the SmartRoute Office Team or Super Admin.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 text-center text-sm text-slate-500">
        Loading ambulance operator console...
      </div>
    );
  }

  const approachingAlert = activeJourney?.junctionAlerts.find((a) => a.status === 'approaching');

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Vehicle Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded border border-slate-200 bg-white p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-bold text-navy-900">
              {ambulanceInfo?.vehicleNumber}
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5" /> Approved & Active
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-600">
            {ambulanceInfo?.serviceName} • Area: {ambulanceInfo?.operatingArea} • Operator:{' '}
            {ambulanceInfo?.driverName}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadOperatorState(true)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <div className="text-right">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Emergency Status
            </div>
            {activeJourney ? (
              <span className="mt-0.5 inline-flex items-center gap-1.5 rounded bg-red-700 px-3 py-1 text-xs font-bold text-white">
                <AlertOctagon className="h-3.5 w-3.5" />
                ACTIVE ({activeJourney.journeyCode})
              </span>
            ) : (
              <span className="mt-0.5 inline-flex items-center gap-1.5 rounded bg-blue-100 px-3 py-1 text-xs font-bold text-blue-900">
                READY FOR DISPATCH
              </span>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-5 rounded border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}
      {statusBanner && (
        <div className="mb-5 rounded border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          {statusBanner}
        </div>
      )}

      {/* Active Emergency View vs Route Setup */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-5">
          {!activeJourney ? (
            <div className="rounded border border-slate-200 bg-white p-5 space-y-4">
              <h2 className="text-base font-bold text-navy-900">
                1. Destination & Starting Location
              </h2>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Destination Hospital
                </label>
                <select
                  value={selectedHospitalId}
                  onChange={(e) => {
                    setSelectedHospitalId(e.target.value);
                    setCalculatedRoute(null);
                  }}
                  className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {hospitals.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.area})
                    </option>
                  ))}
                </select>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    Starting Location (GPS / Manual Test)
                  </label>
                  <button
                    type="button"
                    onClick={detectGps}
                    className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Compass className="h-3.5 w-3.5" /> Detect GPS
                  </button>
                </div>
                <p className="text-xs text-slate-500">{gpsStatus}</p>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Test Corridor Preset (for indoor / lab demonstration)
                  </label>
                  <select
                    value={startLabel}
                    onChange={(e) => {
                      const preset = TEST_LOCATIONS.find((t) => t.label === e.target.value);
                      if (preset) {
                        setStartLat(preset.lat);
                        setStartLng(preset.lng);
                        setStartLabel(preset.label);
                        setCalculatedRoute(null);
                      }
                    }}
                    className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {TEST_LOCATIONS.map((loc) => (
                      <option key={loc.label} value={loc.label}>
                        {loc.label}
                      </option>
                    ))}
                    {!TEST_LOCATIONS.some((t) => t.label === startLabel) && (
                      <option value={startLabel}>{startLabel}</option>
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500">Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={startLat}
                      onChange={(e) => {
                        setStartLat(Number(e.target.value));
                        setCalculatedRoute(null);
                      }}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500">Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={startLng}
                      onChange={(e) => {
                        setStartLng(Number(e.target.value));
                        setCalculatedRoute(null);
                      }}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={handleCalculateRoute}
                  disabled={calculating || !selectedHospitalId}
                  className="inline-flex items-center justify-center gap-2 rounded border border-blue-700 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                >
                  <Navigation className="h-4 w-4" />
                  {calculating ? 'Calculating Route...' : 'Calculate Route & Junctions'}
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmStartOpen(true)}
                  disabled={!selectedHospitalId}
                  className="inline-flex items-center justify-center gap-2 rounded bg-red-700 px-4 py-3 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  <Play className="h-4 w-4" />
                  Start Emergency
                </button>
              </div>

              {calculatedRoute && (
                <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2">
                  <div className="font-bold text-navy-900">Route Calculation Summary</div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Distance / Est. Time:</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {calculatedRoute.distanceKm} km (~{calculatedRoute.estimatedMinutes} min)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Route Source:</span>
                    <span className="font-mono text-slate-800">
                      {calculatedRoute.routeSource === 'osrm'
                        ? 'OSRM Road Routing'
                        : 'Corridor Distance Estimate'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    No live traffic congestion data is fabricated. Matched{' '}
                    <strong>{calculatedRoute.matchedJunctions.length}</strong> junction(s):
                  </div>
                  <ul className="space-y-1">
                    {calculatedRoute.matchedJunctions.map((mj) => (
                      <li key={mj.junctionId} className="flex justify-between text-slate-700">
                        <span>
                          {mj.sequenceOrder}. {mj.code} ({mj.name})
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {mj.direction}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded border-2 border-red-300 bg-white p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <div className="font-mono text-xs font-bold text-red-700">
                    ACTIVE EMERGENCY • {activeJourney.journeyCode}
                  </div>
                  <h2 className="mt-1 text-base font-bold text-navy-900">
                    To: {activeJourney.hospitalName}
                  </h2>
                  <p className="text-xs text-slate-600">
                    From: {activeJourney.startLabel} ({activeJourney.distanceKm} km)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={detectGps}
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Update GPS
                </button>
              </div>

              {approachingAlert ? (
                <div className="rounded border border-red-300 bg-red-50 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-red-900">
                    <ShieldAlert className="h-4 w-4 text-red-700" />
                    EMERGENCY AMBULANCE APPROACHING
                  </div>
                  <div className="mt-1 text-sm font-semibold text-navy-900">
                    Next Junction: {approachingAlert.junctionCode} — {approachingAlert.junctionName}
                  </div>
                  <div className="mt-1 text-xs text-slate-700">
                    Direction: {approachingAlert.direction} • Delivery:{' '}
                    <span className="font-mono uppercase">{approachingAlert.deliveryMode}</span>
                  </div>
                  <div className="mt-2 rounded bg-white/80 p-2 text-[11px] text-slate-600">
                    <strong>Safe Signal Design:</strong> {approachingAlert.safetyInterlockSummary}
                  </div>
                </div>
              ) : (
                <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
                  All junctions along this route have been cleared. You may end the emergency upon
                  hospital arrival.
                </div>
              )}

              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Junction Sequence & Passage Control
                </div>
                <div className="space-y-2">
                  {activeJourney.junctionAlerts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-navy-900">
                          {a.sequenceOrder}. {a.junctionCode} — {a.junctionName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Status: <strong className="uppercase">{a.status}</strong> • {a.direction}
                        </div>
                      </div>
                      {a.status !== 'cleared' && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handlePassJunction(a.junctionId)}
                          className="shrink-0 rounded bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                        >
                          Simulate Passing
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setConfirmEndOpen(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded bg-navy-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-navy-800"
              >
                <Square className="h-4 w-4" />
                End Emergency
              </button>
            </div>
          )}
        </div>

        {/* Map Panel */}
        <div className="space-y-4 lg:col-span-7">
          <RouteMap {...mapProps} heightPx={460} />
          <div className="flex flex-wrap items-center gap-4 rounded border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded bg-blue-700" /> Start (AMB)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded bg-navy-900" /> Hospital (H)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded bg-red-700" /> Approaching Alert
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded bg-amber-700" /> Queued Route Junction
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded bg-emerald-700" /> Cleared Junction
            </span>
          </div>
        </div>
      </div>

      {/* Operator Journey History */}
      <div className="mt-8 rounded border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-navy-900">
          Your Emergency Journey History
        </div>
        {history.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No emergency journeys recorded yet for this vehicle.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Journey ID</th>
                  <th className="px-4 py-2.5">Origin</th>
                  <th className="px-4 py-2.5">Hospital</th>
                  <th className="px-4 py-2.5">Started</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Junctions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold text-navy-900">
                      {h.journeyCode}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{h.startLabel}</td>
                    <td className="px-4 py-2.5 text-slate-800">{h.hospitalName}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {new Date(h.startedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-semibold uppercase">{h.status}</td>
                    <td className="px-4 py-2.5 font-mono">{h.junctionsNotifiedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmStartOpen}
        title="Confirm Start Emergency?"
        description="This will generate an active emergency journey ID and dispatch EMERGENCY AMBULANCE APPROACHING alerts to relevant junctions along the calculated route."
        confirmLabel="Confirm & Dispatch Alerts"
        variant="danger"
        busy={actionBusy}
        onCancel={() => setConfirmStartOpen(false)}
        onConfirm={() => void handleStartEmergency()}
      />

      <ConfirmModal
        open={confirmEndOpen}
        title="Confirm End Emergency?"
        description="This will mark the journey as Completed, clear any remaining junction alerts, and save the record to emergency history."
        confirmLabel="Confirm & End Emergency"
        variant="primary"
        busy={actionBusy}
        onCancel={() => setConfirmEndOpen(false)}
        onConfirm={() => void handleEndEmergency()}
      />
    </div>
  );
}
