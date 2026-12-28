import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  CalendarCheck,
  Search,
  Filter,
  User,
  Clock,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Eye,
  FileText,
  DollarSign,
  RefreshCw,
  ChevronRight,
  ShieldCheck,
  X
} from 'lucide-react';

export default function AdminBookingOversightPage() {
  const [bookings, setBookings] = useState([]);
  const [coordinators, setCoordinators] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Filters
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [coordinatorId, setCoordinatorId] = useState('ALL');
  const [page, setPage] = useState(1);

  // Detail Modal
  const [selectedBooking, setSelectedBooking] = useState(null);

  const loadData = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (search.trim()) params.append('search', search.trim());
      if (status !== 'ALL') params.append('status', status);
      if (coordinatorId !== 'ALL') params.append('coordinatorId', coordinatorId);
      params.append('page', page);
      params.append('limit', '8');

      const res = await api.getAdminBookings(`?${params.toString()}`);
      if (res?.data) {
        setBookings(res.data.bookings || []);
        setCoordinators(res.data.coordinators || []);
        if (res.data.pagination) setPagination(res.data.pagination);
      }
    } catch (err) {
      console.error('Error fetching booking oversight:', err);
      setError(err.message || 'Unable to retrieve booking oversight records.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [status, coordinatorId, page]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    loadData();
  };

  const formatETB = (val) => {
    const num = Number(val) || 0;
    return `${num.toLocaleString('en-US')} ETB`;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'TBD';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-slate-800">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Booking Oversight
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor client inquiries, quotation turnaround, contract executions, and identify delayed cases.
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          disabled={refreshing}
          className="p-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer self-start md:self-center flex items-center gap-1.5 text-xs font-bold"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#F20047]' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Role Permission Boundary Notice */}
      <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center gap-3 text-xs text-slate-700">
        <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
        <p>
          <strong>Operational Boundary:</strong> Executive Administration monitors booking health and compliance. Day-to-day consultations, quotation preparation, and contract generation are managed by Event Coordinators.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="relative w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search reference, customer name, title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </form>

        <div className="w-full sm:w-auto flex items-center gap-2 flex-wrap">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Booking Statuses</option>
            <option value="REQUESTED">Inquiry (Requested)</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="PREPARATION">In Preparation</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          <select
            value={coordinatorId}
            onChange={(e) => {
              setCoordinatorId(e.target.value);
              setPage(1);
            }}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Coordinators</option>
            {coordinators.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bookings Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/70 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-3.5 px-4">Booking Ref</th>
                <th className="py-3.5 px-4">Customer</th>
                <th className="py-3.5 px-4">Event Date & Type</th>
                <th className="py-3.5 px-4">Coordinator</th>
                <th className="py-3.5 px-4">Contract</th>
                <th className="py-3.5 px-4">Payment & Balance</th>
                <th className="py-3.5 px-4">Status & Flags</th>
                <th className="py-3.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#F20047] mb-2" />
                    Loading booking records...
                  </td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No booking records found matching current criteria.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                    {/* Reference */}
                    <td className="py-3.5 px-4 whitespace-nowrap font-mono font-bold text-slate-800">
                      <div>{b.reference}</div>
                      <div className="text-[10px] text-slate-400 font-sans font-normal truncate max-w-[140px]">
                        {b.title}
                      </div>
                    </td>

                    {/* Customer */}
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900">{b.customer?.fullName || 'Client'}</div>
                      <div className="text-[10px] text-slate-400">{b.customer?.phone || b.customer?.email}</div>
                    </td>

                    {/* Event Date & Type */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{formatDate(b.preferredDate)}</div>
                      <div className="text-[10px] text-slate-500">{b.eventType}</div>
                    </td>

                    {/* Coordinator */}
                    <td className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-700">
                      {b.coordinator}
                    </td>

                    {/* Contract */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            b.contractStatus === 'SIGNED' || b.contractStatus === 'COUNTERSIGNED'
                              ? 'bg-emerald-500'
                              : b.contractStatus === 'SENT'
                              ? 'bg-blue-500'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span>
                          {b.contractStatus === 'SIGNED' || b.contractStatus === 'COUNTERSIGNED'
                            ? 'Signed'
                            : b.contractStatus === 'SENT'
                            ? 'Sent'
                            : b.contractStatus || 'Draft'}
                        </span>
                      </span>
                    </td>

                    {/* Financial Summary */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{formatETB(b.totalPaid)}</div>
                      {b.outstandingBalance > 0 ? (
                        <div className="text-[10px] font-medium text-slate-500">
                          Due: <span className="text-slate-800 font-bold">{formatETB(b.outstandingBalance)}</span>
                        </div>
                      ) : (
                        <div className="text-[10px] text-emerald-700 font-medium">Fully Settled</div>
                      )}
                    </td>

                    {/* Status & Flags */}
                    <td className="py-3.5 px-4">
                      <div className="space-y-1">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              b.bookingStatus === 'CONFIRMED'
                                ? 'bg-emerald-500'
                                : b.bookingStatus === 'UNDER_REVIEW'
                                ? 'bg-blue-500'
                                : b.bookingStatus === 'COMPLETED'
                                ? 'bg-slate-500'
                                : b.bookingStatus === 'CANCELLED'
                                ? 'bg-rose-500'
                                : 'bg-amber-500'
                            }`}
                          />
                          <span>
                            {b.bookingStatus === 'CONFIRMED'
                              ? 'Confirmed'
                              : b.bookingStatus === 'UNDER_REVIEW'
                              ? 'Under Review'
                              : b.bookingStatus === 'COMPLETED'
                              ? 'Delivered'
                              : b.bookingStatus === 'REQUESTED'
                              ? 'Requested'
                              : b.bookingStatus}
                          </span>
                        </span>

                        {b.issueFlag && (
                          <div className="flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                            <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                            <span>{b.issueFlag}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Action */}
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => setSelectedBooking(b)}
                        className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3 text-slate-500" />
                        <span>Oversight</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="p-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            Showing{' '}
            <strong className="text-slate-800">
              {bookings.length === 0 ? 0 : (page - 1) * 8 + 1}
            </strong>
            –
            <strong className="text-slate-800">
              {Math.min(page * 8, pagination.totalCount || bookings.length)}
            </strong>{' '}
            of <strong className="text-slate-800">{pagination.totalCount || bookings.length}</strong> bookings
          </div>

          <div className="flex items-center gap-1.5">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              Previous
            </button>

            {Array.from({ length: pagination.totalPages || 1 }, (_, i) => i + 1).map((pNum) => (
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
              disabled={page >= (pagination.totalPages || 1)}
              onClick={() => setPage((p) => Math.min(pagination.totalPages || 1, p + 1))}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Booking Oversight Details Modal */}
      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs animate-fade-in">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-xs font-black text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                  {selectedBooking.reference}
                </span>
                <h3 className="text-base font-black text-slate-900 mt-1">{selectedBooking.title}</h3>
              </div>
              <button onClick={() => setSelectedBooking(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1.5">
                <div className="font-bold text-slate-900">Client Information</div>
                <div className="text-slate-700">Name: {selectedBooking.customer?.fullName}</div>
                <div className="text-slate-700">Phone: {selectedBooking.customer?.phone || 'N/A'}</div>
                <div className="text-slate-700">Email: {selectedBooking.customer?.email}</div>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div>
                  <span className="text-slate-400 font-bold text-[10px] uppercase block">Agreed Contract</span>
                  <span className="font-extrabold text-slate-900 text-sm">{formatETB(selectedBooking.agreedTotal)}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-[10px] uppercase block">Verified Collections</span>
                  <span className="font-extrabold text-emerald-700 text-sm">{formatETB(selectedBooking.totalPaid)}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-[10px] uppercase block">Outstanding Balance</span>
                  <span className="font-extrabold text-amber-700 text-sm">
                    {formatETB(selectedBooking.outstandingBalance)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-[10px] uppercase block">Assigned Coordinator</span>
                  <span className="font-bold text-slate-800">{selectedBooking.coordinator}</span>
                </div>
              </div>

              {selectedBooking.issueFlag && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Flagged Issue:</strong> {selectedBooking.issueFlag}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 text-right">
              <button
                onClick={() => setSelectedBooking(null)}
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

