import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Download, RefreshCw, Search } from 'lucide-react';
import type { EmergencyJourney } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function HistoryReportsPage() {
  const { user } = useAuth();
  const [journeys, setJourneys] = useState<EmergencyJourney[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const isAdminOrOffice = user?.role === 'super_admin' || user?.role === 'office_team';

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isAdminOrOffice) {
        const params = new URLSearchParams();
        if (statusFilter !== 'all') params.set('status', statusFilter);
        if (search.trim()) params.set('search', search.trim());
        const res = await apiRequest<{ journeys: EmergencyJourney[] }>(
          `/api/emergencies?${params.toString()}`
        );
        setJourneys(res.journeys);
      } else {
        const res = await apiRequest<{ history: EmergencyJourney[] }>('/api/emergencies/my');
        let list = res.history;
        if (statusFilter !== 'all') {
          list = list.filter((j) => j.status === statusFilter);
        }
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          list = list.filter(
            (j) =>
              j.journeyCode.toLowerCase().includes(q) ||
              j.hospitalName.toLowerCase().includes(q) ||
              j.startLabel.toLowerCase().includes(q)
          );
        }
        setJourneys(list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load emergency history.');
    } finally {
      setLoading(false);
    }
  }, [isAdminOrOffice, search, statusFilter]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const csvUrl = `/api/emergencies/export/csv${
    statusFilter !== 'all' ? `?status=${statusFilter}` : ''
  }`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Emergency History & Reports</h1>
          <p className="text-sm text-slate-600">
            Audit emergency journey timelines, destination hospitals, and notified traffic junctions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadHistory()}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {isAdminOrOffice && (
            <a
              href={csvUrl}
              className="inline-flex items-center gap-1.5 rounded bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              <Download className="h-4 w-4" />
              Export CSV Report
            </a>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-white p-3.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by Journey ID, Vehicle No., Start, or Hospital..."
            className="w-full rounded border border-slate-300 py-1.5 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5">
          {(['all', 'active', 'completed'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded px-3 py-1.5 text-xs font-semibold capitalize ${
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

      {error && (
        <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading emergency records...</div>
        ) : journeys.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No emergency journey records match your filter.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Journey ID</th>
                <th className="px-4 py-3">Ambulance</th>
                <th className="px-4 py-3">Starting Location</th>
                <th className="px-4 py-3">Destination Hospital</th>
                <th className="px-4 py-3">Start Time</th>
                <th className="px-4 py-3">End Time</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Junctions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {journeys.map((j) => {
                const expanded = expandedId === j.id;
                return (
                  <React.Fragment key={j.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                        {j.journeyCode}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-800">{j.vehicleNumber}</td>
                      <td className="px-4 py-3 text-slate-700">{j.startLabel}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{j.hospitalName}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {new Date(j.startedAt).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {j.endedAt ? new Date(j.endedAt).toLocaleString() : 'In Progress'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded px-2 py-0.5 font-semibold uppercase ${
                            j.status === 'active'
                              ? 'bg-red-100 text-red-900'
                              : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {j.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : j.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {j.junctionsNotifiedCount}
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-slate-50">
                        <td colSpan={8} className="px-4 py-3">
                          <div className="text-[11px] font-semibold uppercase text-slate-600">
                            Junctions Notified ({j.distanceKm} km • ~{j.estimatedMinutes} min via{' '}
                            {j.routeSource})
                          </div>
                          {j.junctionAlerts.length === 0 ? (
                            <div className="mt-1 text-slate-500">
                              No junctions intersected this route corridor.
                            </div>
                          ) : (
                            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {j.junctionAlerts.map((a) => (
                                <div
                                  key={a.id}
                                  className="rounded border border-slate-200 bg-white p-2.5"
                                >
                                  <div className="font-mono font-bold text-navy-900">
                                    #{a.sequenceOrder} {a.junctionCode} — {a.junctionName}
                                  </div>
                                  <div className="text-[11px] text-slate-600">
                                    Status: <strong className="uppercase">{a.status}</strong> •{' '}
                                    {a.direction} • {a.deliveryMode}
                                  </div>
                                  <div className="mt-1 text-[10px] text-slate-500">
                                    Alerted:{' '}
                                    {a.alertedAt ? new Date(a.alertedAt).toLocaleTimeString() : '-'}{' '}
                                    | Cleared:{' '}
                                    {a.clearedAt ? new Date(a.clearedAt).toLocaleTimeString() : '-'}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
