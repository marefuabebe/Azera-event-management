import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  LayoutGrid,
  CalendarCheck,
  Calendar,
  CreditCard,
  Users,
  Building,
  TrendingUp,
  ShieldCheck,
  Bell,
  CheckCheck,
  Clock,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  FileText,
  DollarSign,
  ChevronRight,
  Filter
} from 'lucide-react';

export default function AdminExecutiveDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [timeFilter, setTimeFilter] = useState('ALL'); // 'TODAY' | 'MONTH' | 'QUARTER' | 'YEAR' | 'ALL'

  const loadData = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const res = await api.getAdminDashboard();
      if (res?.data) {
        setData(res.data);
      }
    } catch (err) {
      console.error('Failed to load executive dashboard:', err);
      setError(err.message || 'Unable to load executive dashboard data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const formatETB = (val) => {
    const num = Number(val) || 0;
    return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ETB`;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'TBD';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  // Real-time greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const metrics = data?.metrics || {};
  const sections = data?.sections || {};

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-slate-800">
      {/* 1. Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {getGreeting()}, {user?.fullName || 'Aster Aweke'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time business performance, operational progress, and pending management decisions.
          </p>
        </div>

        {/* Date Filter & Refresh */}
        <div className="flex items-center gap-2 self-start md:self-center">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl p-1 text-xs font-semibold">
            {['ALL', 'MONTH', 'YEAR'].map((period) => (
              <button
                key={period}
                onClick={() => setTimeFilter(period)}
                className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                  timeFilter === period
                    ? 'bg-white text-slate-900 shadow-2xs font-bold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {period === 'ALL' ? 'All Time' : period === 'MONTH' ? 'This Month' : 'This Year'}
              </button>
            ))}
          </div>

          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer"
            title="Refresh metrics"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#F20047]' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => loadData(true)} className="underline font-bold ml-3 cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* 2. Eight Core KPI Summary Cards (Clickable) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        {/* 1. Total Booking Requests */}
        <div
          onClick={() => navigate('/company/admin/bookings')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Inquiries</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <CalendarCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">{metrics.totalBookings ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            All registered inquiries
          </div>
        </div>

        {/* 2. Confirmed Bookings */}
        <div
          onClick={() => navigate('/company/admin/bookings?status=CONFIRMED')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Confirmed Bookings</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">{metrics.confirmedBookings ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            Signed contracts & verified
          </div>
        </div>

        {/* 3. Upcoming Events */}
        <div
          onClick={() => navigate('/company/admin/events?status=CONFIRMED')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Upcoming Events</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">{metrics.upcomingEvents ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            Scheduled on calendar
          </div>
        </div>

        {/* 4. Ongoing Events */}
        <div
          onClick={() => navigate('/company/admin/events?status=IN_PROGRESS')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Ongoing Events</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">{metrics.ongoingEvents ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
            <span>Active on-site production</span>
          </div>
        </div>

        {/* 5. Completed Events */}
        <div
          onClick={() => navigate('/company/admin/events?status=COMPLETED')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Delivered</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <CheckCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">{metrics.completedEvents ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            Delivered successfully
          </div>
        </div>

        {/* 6. Total Verified Revenue */}
        <div
          onClick={() => navigate('/company/admin/finance')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Verified Revenue</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {formatETB(metrics.totalVerifiedRevenue)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            Reconciled collections
          </div>
        </div>

        {/* 7. Outstanding Customer Balances */}
        <div
          onClick={() => navigate('/company/admin/finance')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Outstanding Balances</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {formatETB(metrics.outstandingBalances)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            Pending installments
          </div>
        </div>

        {/* 8. Pending Approval Requests */}
        <div
          onClick={() => navigate('/company/admin/approvals')}
          className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Pending Approvals</span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 group-hover:bg-slate-200 transition-colors">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">{metrics.pendingApprovals ?? 0}</div>
          <div className="text-[11px] text-slate-500 font-medium mt-1">
            Requires management review
          </div>
        </div>
      </div>

      {/* 3. Main Dashboard Sections (Structured Paired Rows to Eliminate Gaps) */}
      <div className="space-y-6">
        {/* Row 1: Approvals & Events Oversight */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Section 1: Pending Management Approvals */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-rose-50 text-[#F20047]">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Pending Management Approvals
                    </h2>
                    <p className="text-[11px] text-slate-400">Decisions submitted by Coordinators and Finance Officers</p>
                  </div>
                </div>
                <Link
                  to="/company/admin/approvals"
                  className="text-xs font-bold text-[#F20047] hover:text-rose-700 flex items-center gap-1"
                >
                  <span>View All</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {sections.pendingApprovalsList?.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 text-xs">
                    <CheckCheck className="w-8 h-8 text-emerald-500 mx-auto mb-1.5" />
                    <p className="font-bold text-slate-700">All approval queues are clear</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">No pending requests require management review.</p>
                  </div>
                ) : (
                  sections.pendingApprovalsList?.map((req) => (
                    <div
                      key={req.id}
                      onClick={() => navigate('/company/admin/approvals')}
                      className="py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 rounded-xl px-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-800">{req.reference}</span>
                          <span className="px-2 py-0.2 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            {req.type}
                          </span>
                          {req.amount && (
                            <span className="text-xs font-black text-slate-900">{formatETB(req.amount)}</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-1 mt-0.5">{req.description}</p>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Requested by <span className="font-bold text-slate-600">{req.requestedBy?.fullName}</span> •{' '}
                          {formatDate(req.createdAt)}
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-2">
                        <span className="px-2.5 py-1 bg-rose-50 text-[#F20047] border border-rose-200 rounded-lg text-xs font-bold">
                          Review
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Active & Upcoming Events Oversight */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Upcoming & Ongoing Events
                    </h2>
                    <p className="text-[11px] text-slate-400">Operational milestone progress across active celebrations</p>
                  </div>
                </div>
                <Link
                  to="/company/admin/events"
                  className="text-xs font-bold text-[#F20047] hover:text-rose-700 flex items-center gap-1"
                >
                  <span>Event Oversight</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {sections.activeEventsList?.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 text-xs">
                    No active celebrations scheduled at this time.
                  </div>
                ) : (
                  sections.activeEventsList?.map((ev) => (
                    <div key={ev.id} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-700">{ev.reference}</span>
                          <span className="text-xs font-black text-slate-900 truncate">{ev.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-3">
                          <span>{formatDate(ev.date)}</span>
                          <span>•</span>
                          <span>Venue: {ev.location}</span>
                          <span>•</span>
                          <span>Coord: {ev.coordinator}</span>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-[11px] font-bold text-slate-700">{ev.progress}% Milestones</div>
                        <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
                          <div
                            className="h-full bg-emerald-500 rounded-full"
                            style={{ width: `${ev.progress}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Booking Performance & Financial Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Section 3: Booking Performance Overview */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                    <CalendarCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Booking Performance Overview
                    </h2>
                    <p className="text-[11px] text-slate-400">Commercial pipeline distribution across celebration stages</p>
                  </div>
                </div>
                <Link
                  to="/company/admin/bookings"
                  className="text-xs font-bold text-[#F20047] hover:text-rose-700 flex items-center gap-1"
                >
                  <span>All Bookings</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">New Inquiries</div>
                  <div className="text-lg font-black text-slate-900 mt-1">
                    {sections.bookingsByStatus?.REQUESTED || 0}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Pending Review</div>
                </div>
                <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100">
                  <div className="text-[10px] font-bold text-blue-600 uppercase">Under Review</div>
                  <div className="text-lg font-black text-blue-900 mt-1">
                    {sections.bookingsByStatus?.UNDER_REVIEW || 0}
                  </div>
                  <div className="text-[10px] text-blue-500 mt-0.5">Consultation Stage</div>
                </div>
                <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-100">
                  <div className="text-[10px] font-bold text-emerald-600 uppercase">Confirmed</div>
                  <div className="text-lg font-black text-emerald-900 mt-1">
                    {sections.bookingsByStatus?.CONFIRMED || 0}
                  </div>
                  <div className="text-[10px] text-emerald-500 mt-0.5">Contracts Signed</div>
                </div>
                <div className="p-3 bg-slate-100/70 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Completed</div>
                  <div className="text-lg font-black text-slate-800 mt-1">
                    {sections.bookingsByStatus?.COMPLETED || 0}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Delivered</div>
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Financial Performance Summary */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                    <DollarSign className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Financial Performance
                    </h2>
                    <p className="text-[11px] text-slate-400">Verified collections and receivables overview</p>
                  </div>
                </div>
                <Link
                  to="/company/admin/finance"
                  className="text-xs font-bold text-[#F20047] hover:text-rose-700 flex items-center gap-1"
                >
                  <span>Overview</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Verified Revenue</span>
                  <span className="font-extrabold text-emerald-700">{formatETB(metrics.totalVerifiedRevenue)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Outstanding Balances</span>
                  <span className="font-extrabold text-amber-700">{formatETB(metrics.outstandingBalances)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Verified Receipts</span>
                  <span className="font-extrabold text-slate-900">
                    {sections.financialSummary?.verifiedPaymentsCount ?? 0} Reconciled
                  </span>
                </div>

                {/* Progress Bar of Collected vs Outstanding */}
                {(() => {
                  const verified = Number(metrics.totalVerifiedRevenue) || 0;
                  const outstanding = Number(metrics.outstandingBalances) || 0;
                  const total = verified + outstanding;
                  const collectedPct = total > 0 ? Math.round((verified / total) * 100) : 0;
                  return (
                    <div className="pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                        <span>Collection Realization</span>
                        <span className="font-mono text-emerald-600">{collectedPct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                          style={{ width: `${collectedPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>

        {/* Row 3: Employee Task Progress & Partner Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Section 5: Employee Task Progress */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Employee Task Progress
                    </h2>
                    <p className="text-[11px] text-slate-400">Operational task execution and SLA health</p>
                  </div>
                </div>
                <Link
                  to="/company/admin/employees"
                  className="text-xs font-bold text-[#F20047] hover:text-rose-700"
                >
                  Manage
                </Link>
              </div>

              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">In Progress</span>
                  <span className="font-extrabold text-blue-700">{sections.employeeTaskProgress?.inProgress || 0}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Completed</span>
                  <span className="font-extrabold text-emerald-700">{sections.employeeTaskProgress?.completed || 0}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Overdue Deadlines</span>
                  <span className="font-extrabold text-rose-600">{sections.employeeTaskProgress?.overdue || 0}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Reported Blockers</span>
                  <span className="font-extrabold text-amber-600">{sections.employeeTaskProgress?.blocked || 0}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 6: Partner Coordination Overview */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                    <Building className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                      Partner Overview
                    </h2>
                    <p className="text-[11px] text-slate-400">External specialist vendors and service commitments</p>
                  </div>
                </div>
                <Link
                  to="/company/admin/partners"
                  className="text-xs font-bold text-[#F20047] hover:text-rose-700"
                >
                  View
                </Link>
              </div>

              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Active Partners</span>
                  <span className="font-extrabold text-slate-900">{sections.partnerCoordination?.totalPartners || 0}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Active Commitments</span>
                  <span className="font-extrabold text-slate-900">{sections.partnerCoordination?.activeAssignments || 0}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Agreed Costs</span>
                  <span className="font-extrabold text-slate-900">
                    {formatETB(sections.partnerCoordination?.totalAgreedCosts)}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 italic pt-2 border-t border-slate-100">
                  Partner payments are settled outside the platform per service agreements.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

