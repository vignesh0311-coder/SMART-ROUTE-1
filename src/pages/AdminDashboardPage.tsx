import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle,
  Clock,
  Download,
  Eye,
  MapPin,
  Power,
  RefreshCw,
  Shield,
  Square,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type {
  AdminDashboardStats,
  AmbulanceRegistration,
  AuditLogEntry,
  EmergencyJourney,
} from '../../shared/types';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { RouteMap } from '../components/RouteMap';

export function AdminDashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [ambulances, setAmbulances] = useState<AmbulanceRegistration[]>([]);
  const [activeJourneys, setActiveJourneys] = useState<EmergencyJourney[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [officeUsers, setOfficeUsers] = useState<
    Array<{ id: string; name: string; email: string; role: string; is_active: number }>
  >([]);

  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [tab, setTab] = useState<'registrations' | 'active' | 'audit' | 'team'>('registrations');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  const [selectedAmb, setSelectedAmb] = useState<AmbulanceRegistration | null>(null);
  const [confirmState, setConfirmState] = useState<{
    type: 'approve' | 'reject' | 'toggle';
    amb: AmbulanceRegistration;
  } | null>(null);
  const [confirmEndJourney, setConfirmEndJourney] = useState<EmergencyJourney | null>(null);
  const [expandedMapId, setExpandedMapId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Office Team creation form (Super Admin only)
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPass, setNewPass] = useState('');
  const [teamMsg, setTeamMsg] = useState('');

  const loadData = useCallback(async (manual = false) => {
    try {
      if (manual) setRefreshing(true);
      setError('');
      const [statsRes, ambRes, activeRes, auditRes] = await Promise.all([
        apiRequest<AdminDashboardStats>('/api/admin/stats'),
        apiRequest<{ ambulances: AmbulanceRegistration[] }>(
          `/api/admin/ambulances${statusFilter !== 'all' ? `?status=${statusFilter}` : ''}`
        ),
        apiRequest<{ journeys: EmergencyJourney[] }>('/api/emergencies?status=active'),
        apiRequest<{ logs: AuditLogEntry[] }>('/api/admin/audit-logs?limit=80'),
      ]);
      setStats(statsRes);
      setAmbulances(ambRes.ambulances);
      setActiveJourneys(activeRes.journeys);
      setAuditLogs(auditRes.logs);
      setLastRefreshedAt(new Date().toLocaleTimeString());

      if (user?.role === 'super_admin') {
        const teamRes = await apiRequest<{
          users: Array<{ id: string; name: string; email: string; role: string; is_active: number }>;
        }>('/api/admin/office-users');
        setOfficeUsers(teamRes.users);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter, user?.role]);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleEndEmergencyByAdmin = async () => {
    if (!confirmEndJourney) return;
    setActionBusy(true);
    setError('');
    try {
      await apiRequest(`/api/emergencies/${confirmEndJourney.id}/end`, { method: 'POST' });
      setStatusMsg(
        `Emergency ${confirmEndJourney.journeyCode} (${confirmEndJourney.vehicleNumber}) ended and all junction alerts cleared.`
      );
      setConfirmEndJourney(null);
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to end emergency.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmedAction = async (reason?: string) => {
    if (!confirmState) return;
    setActionBusy(true);
    try {
      if (confirmState.type === 'approve') {
        await apiRequest(`/api/admin/ambulances/${confirmState.amb.id}/approve`, {
          method: 'POST',
        });
      } else if (confirmState.type === 'reject') {
        await apiRequest(`/api/admin/ambulances/${confirmState.amb.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
      } else {
        await apiRequest(`/api/admin/ambulances/${confirmState.amb.id}/toggle-active`, {
          method: 'POST',
        });
      }
      setConfirmState(null);
      setSelectedAmb(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateOfficeUser = async (e: FormEvent) => {
    e.preventDefault();
    setTeamMsg('');
    setError('');
    try {
      await apiRequest('/api/admin/office-users', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          phone: newPhone || undefined,
          password: newPass,
        }),
      });
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setNewPass('');
      setTeamMsg('Office Team account created successfully.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Office Team account.');
    }
  };

  const statusBadge = (status: AmbulanceRegistration['status'], isActive: boolean) => {
    if (status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
          <Clock className="h-3 w-3" /> Pending
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900">
          <XCircle className="h-3 w-3" /> Rejected
        </span>
      );
    }
    return isActive ? (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
        <CheckCircle className="h-3 w-3" /> Approved
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800">
        Deactivated
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Administrator Dashboard</h1>
          <p className="text-sm text-slate-600">
            Verify ambulance registrations, monitor active emergencies, and review audit logs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {lastRefreshedAt && (
            <span className="text-xs text-slate-500">Updated {lastRefreshedAt}</span>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadData(true)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh Data'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="mb-5 rounded border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}

      {error && (
        <div className="mb-5 rounded border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* KPI Summary Cards */}
      {stats && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Total Ambulances', value: stats.totalAmbulances, cls: 'text-navy-900' },
            { label: 'Pending Review', value: stats.pendingRegistrations, cls: 'text-amber-700' },
            { label: 'Approved', value: stats.approvedAmbulances, cls: 'text-emerald-700' },
            { label: 'Rejected', value: stats.rejectedRegistrations, cls: 'text-red-700' },
            { label: 'Active Journeys', value: stats.activeEmergencies, cls: 'text-red-700' },
            { label: 'Completed History', value: stats.completedEmergencies, cls: 'text-blue-700' },
          ].map((card) => (
            <div key={card.label} className="rounded border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">{card.label}</div>
              <div className={`mt-1 font-mono text-2xl font-bold ${card.cls}`}>{card.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'registrations', label: 'Ambulance Registrations' },
          { id: 'active', label: `Active Emergencies (${activeJourneys.length})` },
          { id: 'audit', label: 'Audit Logs' },
          ...(user?.role === 'super_admin' ? [{ id: 'team', label: 'Office Team Accounts' }] : []),
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded px-3.5 py-1.5 text-sm font-medium ${
              tab === t.id
                ? 'bg-navy-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading dashboard records...
        </div>
      ) : tab === 'registrations' ? (
        <div className="rounded border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div className="text-sm font-semibold text-navy-900">Registered Vehicles</div>
            <div className="flex gap-1.5">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded px-2.5 py-1 text-xs font-semibold capitalize ${
                    statusFilter === st
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {ambulances.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No ambulance registrations found for this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Vehicle No.</th>
                    <th className="px-4 py-3">Service / Hospital</th>
                    <th className="px-4 py-3">Area</th>
                    <th className="px-4 py-3">Operator</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {ambulances.map((amb) => (
                    <tr key={amb.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                        {amb.vehicleNumber}
                      </td>
                      <td className="px-4 py-3 text-slate-800">{amb.serviceName}</td>
                      <td className="px-4 py-3 text-slate-600">{amb.operatingArea}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{amb.driverName}</div>
                        <div className="text-xs text-slate-500">{amb.contactNumber}</div>
                      </td>
                      <td className="px-4 py-3">{statusBadge(amb.status, amb.isActive)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedAmb(amb)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" /> Details
                          </button>
                          {amb.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setConfirmState({ type: 'approve', amb })}
                                className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmState({ type: 'reject', amb })}
                                className="rounded bg-red-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-800"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {amb.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => setConfirmState({ type: 'toggle', amb })}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Power className="h-3.5 w-3.5" />
                              {amb.isActive ? 'Deactivate' : 'Activate'}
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
        </div>
      ) : tab === 'active' ? (
        <div className="space-y-4">
          {activeJourneys.length === 0 ? (
            <div className="rounded border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No active emergency journeys right now.
            </div>
          ) : (
            activeJourneys.map((j) => {
              const showMap = expandedMapId === j.id;
              return (
                <div key={j.id} className="rounded border border-red-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <span className="rounded bg-red-100 px-2 py-0.5 font-mono text-xs font-bold text-red-900">
                        ACTIVE • {j.journeyCode}
                      </span>
                      <h3 className="mt-1 text-base font-bold text-navy-900">
                        {j.vehicleNumber} → {j.hospitalName}
                      </h3>
                      <div className="text-xs text-slate-500">
                        Started: {new Date(j.startedAt).toLocaleString()} • {j.distanceKm} km • ~
                        {j.estimatedMinutes} min
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedMapId(showMap ? null : j.id)}
                        className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <MapPin className="h-3.5 w-3.5 text-blue-700" />
                        {showMap ? 'Hide Route Map' : 'View Route Map'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmEndJourney(j)}
                        className="inline-flex items-center gap-1.5 rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                      >
                        <Square className="h-3.5 w-3.5" />
                        End Emergency
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {j.junctionAlerts.map((a) => (
                      <span
                        key={a.id}
                        className={`rounded border px-2.5 py-1 text-xs font-medium ${
                          a.status === 'approaching'
                            ? 'border-red-300 bg-red-50 font-semibold text-red-900'
                            : a.status === 'cleared'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {a.junctionCode} ({a.junctionName}): {a.status.toUpperCase()}
                      </span>
                    ))}
                  </div>
                  {showMap && (
                    <div className="pt-2">
                      <RouteMap
                        heightPx={320}
                        start={{ lat: j.startLat, lng: j.startLng, label: j.startLabel }}
                        hospital={{ lat: j.hospitalLat, lng: j.hospitalLng, name: j.hospitalName }}
                        routeCoordinates={j.routeCoordinates}
                        isEmergencyActive={true}
                        junctions={j.junctionAlerts.map((a) => ({
                          id: a.junctionId,
                          code: a.junctionCode,
                          name: a.junctionName,
                          lat: a.lat,
                          lng: a.lng,
                          status: a.status === 'cancelled' ? 'none' : a.status,
                          direction: a.direction,
                        }))}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : tab === 'audit' ? (
        <div className="overflow-x-auto rounded border border-slate-200 bg-white">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No audit entries yet.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{log.actorEmail}</div>
                      <div className="text-[11px] uppercase text-slate-500">{log.actorRole}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-navy-900">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded border border-slate-200 bg-white p-5 lg:col-span-5">
            <div className="flex items-center gap-2 text-navy-900">
              <UserPlus className="h-4 w-4 text-blue-700" />
              <h2 className="text-base font-bold">Add Office Team Member</h2>
            </div>
            {teamMsg && (
              <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {teamMsg}
              </div>
            )}
            <form onSubmit={handleCreateOfficeUser} className="mt-4 space-y-3">
              <input
                type="text"
                required
                placeholder="Full Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="email"
                required
                placeholder="Email Address"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Phone (optional)"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Password (min 8 chars)"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Create Office Team Account
              </button>
            </form>
          </div>

          <div className="overflow-x-auto rounded border border-slate-200 bg-white lg:col-span-7">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {officeUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-navy-900">
                        <Shield className="h-3 w-3" /> {u.role.replace('_', ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {selectedAmb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded border border-slate-200 bg-white p-6 shadow-lg">
            <h2 className="text-lg font-bold text-navy-900">
              Registration Details — {selectedAmb.vehicleNumber}
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <dt className="text-slate-500">Service / Hospital</dt>
                <dd className="font-medium text-slate-900">{selectedAmb.serviceName}</dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <dt className="text-slate-500">Operating Area</dt>
                <dd className="font-medium text-slate-900">{selectedAmb.operatingArea}</dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <dt className="text-slate-500">Operator Name</dt>
                <dd className="font-medium text-slate-900">{selectedAmb.driverName}</dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <dt className="text-slate-500">Contact & Email</dt>
                <dd className="font-medium text-slate-900">
                  {selectedAmb.contactNumber} • {selectedAmb.email}
                </dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-1.5">
                <dt className="text-slate-500">Submitted At</dt>
                <dd className="text-slate-700">{new Date(selectedAmb.createdAt).toLocaleString()}</dd>
              </div>
              {selectedAmb.rejectionReason && (
                <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                  <strong>Rejection Reason:</strong> {selectedAmb.rejectionReason}
                </div>
              )}
              {selectedAmb.hasDocument && (
                <div className="pt-2">
                  <a
                    href={`/api/admin/ambulances/${selectedAmb.id}/document`}
                    className="inline-flex items-center gap-1.5 rounded border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Supporting Document ({selectedAmb.documentOriginalName})
                  </a>
                </div>
              )}
            </dl>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedAmb(null)}
                className="rounded border border-slate-300 px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmModal
        open={Boolean(confirmState)}
        title={
          confirmState?.type === 'approve'
            ? `Approve ${confirmState.amb.vehicleNumber}?`
            : confirmState?.type === 'reject'
            ? `Reject ${confirmState.amb.vehicleNumber}?`
            : `${confirmState?.amb.isActive ? 'Deactivate' : 'Activate'} ${
                confirmState?.amb.vehicleNumber
              }?`
        }
        description={
          confirmState?.type === 'approve'
            ? 'Approving this vehicle grants the operator access to start emergency journeys and dispatch junction alerts.'
            : confirmState?.type === 'reject'
            ? 'Provide a clear reason for rejecting this ambulance registration.'
            : `This will ${
                confirmState?.amb.isActive ? 'suspend' : 'restore'
              } emergency console access for this ambulance operator.`
        }
        confirmLabel={
          confirmState?.type === 'approve'
            ? 'Confirm Approval'
            : confirmState?.type === 'reject'
            ? 'Confirm Rejection'
            : 'Confirm Change'
        }
        variant={confirmState?.type === 'reject' ? 'danger' : 'primary'}
        requireReason={confirmState?.type === 'reject'}
        reasonLabel="Rejection Reason"
        reasonPlaceholder="e.g. Missing hospital authorization letter or invalid registration format"
        busy={actionBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirmedAction}
      />
      <ConfirmModal
        open={Boolean(confirmEndJourney)}
        title={`End Emergency ${confirmEndJourney?.journeyCode ?? ''}?`}
        description={`This administrator action will mark emergency journey ${confirmEndJourney?.journeyCode ?? ''} (${confirmEndJourney?.vehicleNumber ?? ''}) as Completed and clear all remaining junction alerts.`}
        confirmLabel="Confirm & End Emergency"
        variant="danger"
        busy={actionBusy}
        onCancel={() => setConfirmEndJourney(null)}
        onConfirm={() => void handleEndEmergencyByAdmin()}
      />
    </div>
  );
}
