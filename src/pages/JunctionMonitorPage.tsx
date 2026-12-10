import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  KeyRound,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { IotDevice, IotEventLog, Junction } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { RouteMap } from '../components/RouteMap';

interface SafetyPlanResponse {
  junctionCode: string;
  plan: {
    corridorDirection: string;
    conflictingMovementsCleared: string[];
    minAmberSeconds: number;
    allRedInterlockSeconds: number;
    pedestrianClearanceSeconds: number;
    failSafeRevertSeconds: number;
    hardwareControlEnabled: boolean;
    summary: string;
    steps: Array<{
      phase: string;
      durationSeconds: number;
      description: string;
    }>;
  };
}

export function JunctionMonitorPage() {
  const { user } = useAuth();
  const [junctions, setJunctions] = useState<Junction[]>([]);
  const [logs, setLogs] = useState<IotEventLog[]>([]);
  const [devices, setDevices] = useState<IotDevice[]>([]);
  const [tab, setTab] = useState<'junctions' | 'logs' | 'devices'>('junctions');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [showMap, setShowMap] = useState(true);
  const [error, setError] = useState('');
  const [provisionedToken, setProvisionedToken] = useState<{
    deviceId: string;
    deviceToken: string;
  } | null>(null);
  const [safetyModal, setSafetyModal] = useState<SafetyPlanResponse | null>(null);

  const loadData = useCallback(async (manual = false) => {
    try {
      if (manual) setRefreshing(true);
      setError('');
      const [jRes, lRes] = await Promise.all([
        apiRequest<{ junctions: Junction[] }>('/api/iot/junctions'),
        apiRequest<{ logs: IotEventLog[] }>('/api/iot/logs?limit=50'),
      ]);
      setJunctions(jRes.junctions);
      setLogs(lRes.logs);
      setLastSyncedAt(new Date().toLocaleTimeString());

      if (user?.role === 'super_admin' || user?.role === 'office_team') {
        const dRes = await apiRequest<{ devices: IotDevice[] }>('/api/iot/devices');
        setDevices(dRes.devices);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load junction telemetry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.role]);

  useEffect(() => {
    void loadData(false);
    let pollTimer: number | null = null;
    const startFallbackPolling = () => {
      if (pollTimer === null) {
        pollTimer = window.setInterval(() => {
          void loadData(false);
        }, 4000);
      }
    };

    const es = new EventSource('/api/iot/stream');
    es.addEventListener('junction_update', () => {
      void loadData(false);
    });
    es.onerror = () => {
      es.close();
      startFallbackPolling();
    };

    return () => {
      es.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [loadData]);

  const inspectSafetyPlan = async (junctionId: string) => {
    try {
      const res = await apiRequest<SafetyPlanResponse>(`/api/iot/junctions/${junctionId}/safety-plan`);
      setSafetyModal(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch safety interlock plan.');
    }
  };

  const handleProvisionToken = async (deviceId: string) => {
    try {
      const res = await apiRequest<{ deviceId: string; deviceToken: string }>(
        `/api/iot/devices/${deviceId}/provision-token`,
        { method: 'POST' }
      );
      setProvisionedToken(res);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Token provisioning failed.');
    }
  };

  const handleSetSimulated = async (deviceId: string) => {
    try {
      await apiRequest(`/api/iot/devices/${deviceId}/set-simulated`, { method: 'POST' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch mode.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Junction Monitoring & IoT Console</h1>
          <p className="text-sm text-slate-600">
            Live corridor alert status, safe signal-interlock verification, and ESP32 controller
            diagnostics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {lastSyncedAt && (
            <span className="text-xs text-slate-500">Synced {lastSyncedAt}</span>
          )}
          <button
            type="button"
            onClick={() => setShowMap((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <MapPin className="h-3.5 w-3.5 text-blue-700" />
            {showMap ? 'Hide Map' : 'Show Corridor Map'}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadData(true)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh Telemetry'}
          </button>
        </div>
      </div>

      {/* Explicit hardware vs simulation banner */}
      <div className="mb-5 rounded border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
        <strong>Hardware Transparency & Signal Safety:</strong> Modules labeled{' '}
        <span className="font-mono font-semibold">SIMULATED</span> operate via the backend
        demonstration simulator because physical ESP32 controllers are not currently attached.
        Physical signal-relay changes remain locked until authorized municipal traffic-controller
        integration.
      </div>

      {error && (
        <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      {provisionedToken && (
        <div className="mb-5 rounded border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
          <div className="font-bold">
            New ESP32 Hardware Token Provisioned for {provisionedToken.deviceId}
          </div>
          <div className="mt-1 font-mono select-all rounded bg-white px-2.5 py-1.5 border border-emerald-200">
            {provisionedToken.deviceToken}
          </div>
          <p className="mt-1 text-emerald-800">
            Copy this token into your ESP32 sketch (`DEVICE_TOKEN`). It is stored hashed and will
            not be shown again.
          </p>
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab('junctions')}
          className={`rounded px-3.5 py-1.5 text-sm font-medium ${
            tab === 'junctions'
              ? 'bg-navy-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          Traffic Junctions ({junctions.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('logs')}
          className={`rounded px-3.5 py-1.5 text-sm font-medium ${
            tab === 'logs'
              ? 'bg-navy-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          IoT Event Logs ({logs.length})
        </button>
        {(user?.role === 'super_admin' || user?.role === 'office_team') && (
          <button
            type="button"
            onClick={() => setTab('devices')}
            className={`rounded px-3.5 py-1.5 text-sm font-medium ${
              tab === 'devices'
                ? 'bg-navy-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            ESP32 Device Registry ({devices.length})
          </button>
        )}
      </div>

      {loading ? (
        <div className="rounded border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading junction status...
        </div>
      ) : tab === 'junctions' ? (
        <div className="space-y-5">
          {showMap && junctions.length > 0 && (
            <div className="rounded border border-slate-200 bg-white p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                Live Corridor Junction Map ({junctions.length} Junctions)
              </div>
              <RouteMap
                heightPx={340}
                isEmergencyActive={junctions.some((j) => j.alertStatus === 'approaching')}
                junctions={junctions.map((j) => ({
                  id: j.id,
                  code: j.code,
                  name: j.name,
                  lat: j.lat,
                  lng: j.lng,
                  status: j.alertStatus,
                  direction: j.activeDirection || undefined,
                }))}
              />
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {junctions.map((j) => {
            const isApproaching = j.alertStatus === 'approaching';
            const isQueued = j.alertStatus === 'queued';

            return (
              <div
                key={j.id}
                className={`rounded border bg-white p-4 ${
                  isApproaching
                    ? 'border-2 border-red-600'
                    : isQueued
                    ? 'border-amber-300'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-slate-500">{j.code}</div>
                    <h2 className="text-base font-bold text-navy-900">{j.name}</h2>
                    <div className="text-xs text-slate-500">{j.roadCorridor}</div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                      j.connectionMode === 'hardware' && j.deviceStatus === 'online'
                        ? 'bg-emerald-100 text-emerald-900'
                        : j.connectionMode === 'hardware'
                        ? 'bg-red-100 text-red-900'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {j.connectionMode === 'simulated'
                      ? 'SIMULATED'
                      : `ESP32 ${j.deviceStatus.toUpperCase()}`}
                  </span>
                </div>

                {isApproaching && (
                  <div className="mt-3 rounded border border-red-300 bg-red-50 p-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-red-900">
                      <ShieldAlert className="h-4 w-4 text-red-700" />
                      EMERGENCY AMBULANCE APPROACHING
                    </div>
                    <div className="mt-1 text-xs text-red-800">
                      Vehicle: <strong className="font-mono">{j.activeVehicleNumber}</strong> •{' '}
                      {j.activeDirection}
                    </div>
                    <div className="font-mono text-[11px] text-red-700">
                      Journey: {j.activeJourneyCode}
                    </div>
                  </div>
                )}

                {isQueued && (
                  <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                    <strong>QUEUED ON ROUTE:</strong> {j.activeVehicleNumber} ({j.activeJourneyCode}
                    ) • {j.activeDirection}
                  </div>
                )}

                <dl className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Signal State</dt>
                    <dd className="font-mono font-semibold text-navy-900">{j.signalPhase}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Alert Status</dt>
                    <dd className="font-semibold uppercase text-slate-800">{j.alertStatus}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Last Updated</dt>
                    <dd className="text-slate-600">{new Date(j.lastUpdateAt).toLocaleTimeString()}</dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={() => void inspectSafetyPlan(j.id)}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-700" />
                  View Signal Safety Interlock
                </button>
              </div>
            );
          })}
          </div>
        </div>
      ) : tab === 'logs' ? (
        <div className="overflow-x-auto rounded border border-slate-200 bg-white">
          {logs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No IoT events recorded yet. Start an emergency journey to generate junction alerts.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Device / Junction</th>
                  <th className="px-4 py-2.5">Event</th>
                  <th className="px-4 py-2.5">Journey</th>
                  <th className="px-4 py-2.5">Mode</th>
                  <th className="px-4 py-2.5">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-navy-900">
                      {l.deviceId} ({l.junctionCode})
                    </td>
                    <td className="px-4 py-2.5 font-mono text-blue-800">{l.eventType}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">
                      {l.journeyCode || '-'}
                    </td>
                    <td className="px-4 py-2.5 uppercase text-slate-600">{l.deliveryMode}</td>
                    <td className="max-w-xs truncate px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {l.payloadJson}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Device ID</th>
                <th className="px-4 py-3">Mapped Junction</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Heartbeat</th>
                <th className="px-4 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {devices.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-mono font-semibold text-navy-900">{d.deviceId}</td>
                  <td className="px-4 py-3">
                    {d.junctionCode} — {d.junctionName}
                  </td>
                  <td className="px-4 py-3 uppercase">{d.connectionMode}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 font-mono uppercase">
                      {d.status === 'online' ? (
                        <Activity className="h-3.5 w-3.5 text-emerald-600" />
                      ) : d.status === 'simulated' ? (
                        <Radio className="h-3.5 w-3.5 text-blue-600" />
                      ) : (
                        <Cpu className="h-3.5 w-3.5 text-red-600" />
                      )}
                      {d.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {d.lastHeartbeatAt ? new Date(d.lastHeartbeatAt).toLocaleString() : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      {user?.role === 'super_admin' && (
                        <button
                          type="button"
                          onClick={() => void handleProvisionToken(d.deviceId)}
                          className="inline-flex items-center gap-1 rounded bg-navy-900 px-2.5 py-1 font-semibold text-white hover:bg-navy-800"
                        >
                          <KeyRound className="h-3 w-3" /> Provision Hardware Token
                        </button>
                      )}
                      {d.connectionMode === 'hardware' && (
                        <button
                          type="button"
                          onClick={() => void handleSetSimulated(d.deviceId)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Switch to Simulated
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Safety Interlock Modal */}
      {safetyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded border border-slate-200 bg-white p-6 shadow-lg">
            <h2 className="text-lg font-bold text-navy-900">
              Safe Signal-Control Sequence — {safetyModal.junctionCode}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Corridor Direction: <strong>{safetyModal.plan.corridorDirection}</strong> • Hardware
              Relay Control:{' '}
              <strong>
                {safetyModal.plan.hardwareControlEnabled ? 'ENABLED' : 'LOCKED (ADVISORY ONLY)'}
              </strong>
            </p>
            <div className="mt-4 space-y-2.5">
              {safetyModal.plan.steps.map((s, idx) => (
                <div
                  key={s.phase}
                  className="rounded border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-mono font-bold text-navy-900">
                    <span>
                      {idx + 1}. {s.phase}
                    </span>
                    {s.durationSeconds > 0 && <span>{s.durationSeconds}s</span>}
                  </div>
                  <p className="mt-1 text-slate-700">{s.description}</p>
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSafetyModal(null)}
                className="rounded bg-navy-900 px-4 py-1.5 text-sm font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
