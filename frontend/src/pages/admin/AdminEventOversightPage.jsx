import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  Calendar,
  Clock,
  MapPin,
  User,
  Users,
  CheckCircle2,
  AlertTriangle,
  Search,
  Filter,
  RefreshCw,
  Eye,
  Check,
  Building,
  X,
  LayoutGrid,
  List,
  ShieldCheck
} from 'lucide-react';

export default function AdminEventOversightPage() {
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({ total: 0, upcoming: 0, ongoing: 0, completed: 0, delayed: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Filters & View Mode
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'DELAYED'
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  const [page, setPage] = useState(1);

  // Modal
  const [selectedEvent, setSelectedEvent] = useState(null);

  const loadData = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (statusFilter !== 'ALL' && statusFilter !== 'DELAYED') {
        params.append('status', statusFilter);
      }
      if (search.trim()) params.append('search', search.trim());

      const res = await api.getAdminEvents(`?${params.toString()}`);
      if (res?.data) {
        let evList = res.data.events || [];
        if (statusFilter === 'DELAYED') {
          evList = evList.filter((e) => e.isDelayed);
        }
        setEvents(evList);
        if (res.data.summary) setSummary(res.data.summary);
      }
    } catch (err) {
      console.error('Error fetching event oversight:', err);
      setError(err.message || 'Unable to retrieve event oversight data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setPage(1);
    loadData();
  }, [statusFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    loadData();
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'TBD';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  // Status Pill with Semantic Micro-Dot (Cohesive & Professional)
  const renderStatusPill = (status) => {
    let dotColor = 'bg-slate-400';
    let label = status;

    if (status === 'CONFIRMED') {
      dotColor = 'bg-emerald-500';
      label = 'Confirmed';
    } else if (status === 'IN_PROGRESS') {
      dotColor = 'bg-blue-500 animate-pulse';
      label = 'In Progress';
    } else if (status === 'COMPLETED') {
      dotColor = 'bg-slate-500';
      label = 'Delivered';
    } else if (status === 'CANCELLED') {
      dotColor = 'bg-rose-500';
      label = 'Cancelled';
    } else if (status === 'UNDER_REVIEW') {
      dotColor = 'bg-amber-500';
      label = 'Under Review';
    }

    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
        <span className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0`} />
        <span>{label}</span>
      </span>
    );
  };

  // Pagination calculations
  const pageSize = viewMode === 'grid' ? 6 : 8;
  const totalCount = events.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedEvents = events.slice((page - 1) * pageSize, page * pageSize);

  const kpiFilterCards = [
    { key: 'ALL', label: 'All Events', count: summary.total },
    { key: 'CONFIRMED', label: 'Upcoming', count: summary.upcoming },
    { key: 'IN_PROGRESS', label: 'Ongoing', count: summary.ongoing },
    { key: 'COMPLETED', label: 'Delivered', count: summary.completed },
    { key: 'DELAYED', label: 'Delayed / At Risk', count: summary.delayed, isRisk: true }
  ];

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-slate-800">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Event Oversight
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor company-wide milestone completion, venue schedules, lead coordinators, and delayed celebrations.
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          disabled={refreshing}
          className="p-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer self-start md:self-center flex items-center gap-1.5 text-xs font-semibold"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-slate-700' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Operational Boundary Notice */}
      <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center gap-3 text-xs text-slate-700">
        <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
        <span>
          <strong>Operational Governance:</strong> Event Coordinators supervise on-site planning. Operations Staff execute assigned tasks. Executive Administration intervenes through formal management escalations.
        </span>
      </div>

      {/* Summary KPI Filter Cards (Subtle, Authoritative Palette) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {kpiFilterCards.map((card) => {
          const isActive = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => { setStatusFilter(card.key); setPage(1); }}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer shadow-2xs ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-800 border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/50'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span
                  className={`text-[11px] font-bold tracking-wider uppercase ${
                    isActive ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {card.label}
                </span>
                {card.isRisk && (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      card.count > 0 ? 'bg-amber-500' : 'bg-slate-300'
                    }`}
                  />
                )}
              </div>
              <div
                className={`text-2xl font-black tracking-tight ${
                  isActive ? 'text-white' : 'text-slate-900'
                }`}
              >
                {card.count}
              </div>
            </button>
          );
        })}
      </div>

      {/* Toolbar: Search + View Mode Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="relative w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by event title, reference, venue..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </form>

        <div className="flex items-center gap-1.5 self-end sm:self-center">
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => { setViewMode('grid'); setPage(1); }}
              className={`p-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Card View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="text-[11px]">Cards</span>
            </button>
            <button
              type="button"
              onClick={() => { setViewMode('list'); setPage(1); }}
              className={`p-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="List View"
            >
              <List className="w-3.5 h-3.5" />
              <span className="text-[11px]">List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content: Card View OR List View */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center text-slate-400 text-xs">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto text-slate-400 mb-2" />
          Loading event oversight telemetry...
        </div>
      ) : events.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center text-slate-400 text-xs">
          No events found for this filter criteria.
        </div>
      ) : viewMode === 'grid' ? (
        /* Grid / Card View */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {paginatedEvents.map((ev) => (
              <div
                key={ev.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs hover:shadow-md transition-all flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200/70">
                      {ev.reference}
                    </span>
                    {renderStatusPill(ev.status)}
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-900 line-clamp-1">{ev.title}</h3>
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 font-medium">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>{ev.customerName}</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-600 bg-slate-50/80 p-3 rounded-xl border border-slate-100">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{formatDate(ev.date)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{ev.venue}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Lead Coord: {ev.coordinator}</span>
                    </div>
                  </div>

                  {/* Milestone Progress Bar */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-400 font-bold text-[10px] uppercase tracking-wider">Milestones</span>
                      <span className="font-bold text-slate-800">
                        {ev.completedMilestones}/{ev.totalMilestones} ({ev.operationalProgress}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          ev.operationalProgress === 100
                            ? 'bg-emerald-600'
                            : 'bg-slate-900'
                        }`}
                        style={{ width: `${ev.operationalProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Refined Contextual Issue Indicator */}
                  {ev.criticalIssue && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-600 text-xs font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="text-[11px] text-slate-600 leading-snug">
                        {ev.criticalIssue}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-slate-100 mt-4 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    {ev.assignedStaffCount} Staff • {ev.assignedPartnersCount} Partners
                  </span>
                  <button
                    onClick={() => setSelectedEvent(ev)}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    View Details
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination Controls for Grid View */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              Showing <strong className="text-slate-800">{events.length === 0 ? 0 : (page - 1) * pageSize + 1}</strong>–
              <strong className="text-slate-800">{Math.min(page * pageSize, totalCount)}</strong> of{' '}
              <strong className="text-slate-800">{totalCount}</strong> events
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Previous
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                <button
                  key={pNum}
                  onClick={() => setPage(pNum)}
                  className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    page === pNum
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {pNum}
                </button>
              ))}
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* List / Table View */
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/75 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Event Reference & Title</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Date & Venue</th>
                  <th className="py-3 px-4">Lead Coordinator</th>
                  <th className="py-3 px-4">Milestone Progress</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-mono text-xs font-bold text-slate-900">{ev.reference}</div>
                      <div className="text-slate-700 font-semibold truncate max-w-xs">{ev.title}</div>
                      {ev.criticalIssue && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1">
                          <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                          <span className="truncate max-w-[200px]">{ev.criticalIssue}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-slate-800">
                      {ev.customerName}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      <div className="font-semibold text-slate-800">{formatDate(ev.date)}</div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[180px]">{ev.venue}</div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-700">
                      {ev.coordinator}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="w-28 space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                          <span>{ev.operationalProgress}%</span>
                          <span className="text-slate-400">{ev.completedMilestones}/{ev.totalMilestones}</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              ev.operationalProgress === 100
                                ? 'bg-emerald-600'
                                : 'bg-slate-900'
                            }`}
                            style={{ width: `${ev.operationalProgress}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      {renderStatusPill(ev.status)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => setSelectedEvent(ev)}
                        className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3 text-slate-500" />
                        <span>Oversight</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Bar for List View */}
          <div className="p-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              Showing <strong className="text-slate-800">{events.length === 0 ? 0 : (page - 1) * pageSize + 1}</strong>–
              <strong className="text-slate-800">{Math.min(page * pageSize, totalCount)}</strong> of{' '}
              <strong className="text-slate-800">{totalCount}</strong> events
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Previous
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                <button
                  key={pNum}
                  onClick={() => setPage(pNum)}
                  className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    page === pNum
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {pNum}
                </button>
              ))}
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs animate-fade-in">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                  {selectedEvent.reference}
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">{selectedEvent.title}</h3>
              </div>
              <button onClick={() => setSelectedEvent(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <div className="font-bold text-slate-800">Event Details</div>
                <div>Date: {formatDate(selectedEvent.date)}</div>
                <div>Venue: {selectedEvent.venue}</div>
                <div>Lead Coordinator: {selectedEvent.coordinator}</div>
                <div>Client: {selectedEvent.customerName} ({selectedEvent.customerPhone || 'No phone'})</div>
              </div>

              {selectedEvent.partnerServices && selectedEvent.partnerServices.length > 0 && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <div className="font-bold text-slate-800 mb-1">Contracted Vendor Services</div>
                  <div className="flex flex-wrap gap-1">
                    {selectedEvent.partnerServices.map((srv, i) => (
                      <span key={i} className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-700">
                        {srv}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 text-right">
              <button
                onClick={() => setSelectedEvent(null)}
                className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold"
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
