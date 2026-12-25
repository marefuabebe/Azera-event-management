import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import {
  TrendingUp,
  Download,
  Calendar,
  Filter,
  FileText,
  DollarSign,
  CheckCircle2,
  Users,
  Building,
  Star,
  XCircle,
  ShieldCheck,
  RefreshCw,
  Printer,
  Search,
  Briefcase,
  CalendarCheck,
  CreditCard,
  AlertTriangle,
  RotateCcw,
  Clock,
  ArrowRight,
  Layers,
  ChevronRight
} from 'lucide-react';

const REPORT_DEFINITIONS = [
  {
    id: 'EXECUTIVE_SUMMARY',
    num: '01',
    name: 'Executive Management Summary',
    shortDesc: 'Company KPI health, verified revenues, active bookings & workforce.',
    icon: Briefcase
  },
  {
    id: 'BOOKING_PERFORMANCE',
    num: '02',
    name: 'Booking Performance & Funnel',
    shortDesc: 'Inquiry volume, quotation acceptance & stage conversion rates.',
    icon: TrendingUp
  },
  {
    id: 'EVENT_DELIVERY',
    num: '03',
    name: 'Event Delivery & Success',
    shortDesc: 'Milestone checkpoints, on-time event executions & venues.',
    icon: CalendarCheck
  },
  {
    id: 'FINANCIAL_PERFORMANCE',
    num: '04',
    name: 'Financial Performance & Audit',
    shortDesc: 'Reconciled revenues by channel, digital penetration & audits.',
    icon: CreditCard
  },
  {
    id: 'OUTSTANDING_BALANCES',
    num: '05',
    name: 'Outstanding Balances & Aging',
    shortDesc: 'Client receivables ledger, installment status & recovery.',
    icon: AlertTriangle
  },
  {
    id: 'REFUND_ANALYSIS',
    num: '06',
    name: 'Refund & Financial Adjustments',
    shortDesc: 'Director authorized credit concessions & customer refunds.',
    icon: RotateCcw
  },
  {
    id: 'EMPLOYEE_WORKLOAD',
    num: '07',
    name: 'Employee Workload & Capacity',
    shortDesc: 'Coordinator & staff task allocation, backlog & overdue rates.',
    icon: Users
  },
  {
    id: 'PARTNER_UTILIZATION',
    num: '08',
    name: 'Partner Utilization & Spend',
    shortDesc: 'External vendor scopes, category budgets & commitments.',
    icon: Building
  },
  {
    id: 'CUSTOMER_SATISFACTION',
    num: '09',
    name: 'Customer Satisfaction & Reviews',
    shortDesc: 'Client survey scores, feedback ratings & verified reviews.',
    icon: Star
  },
  {
    id: 'CANCELLATION_ANALYSIS',
    num: '10',
    name: 'Cancellation & Loss Analysis',
    shortDesc: 'Terminated inquiries, drop-off stages & unrealized budget.',
    icon: XCircle
  }
];

export default function AdminReportsPage() {
  const [selectedReport, setSelectedReport] = useState('EXECUTIVE_SUMMARY');
  const [period, setPeriod] = useState('ALL'); // 'ALL' | 'MONTH' | 'QUARTER' | 'YEAR'
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  const loadReport = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      params.append('reportType', selectedReport);
      params.append('period', period);

      const res = await api.getAdminReports(`?${params.toString()}`);
      if (res?.data) {
        setReportData(res.data);
      }
    } catch (err) {
      console.error('Error generating report:', err);
      setError(err.message || 'Unable to generate management report.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadReport();
    setSearchTerm('');
  }, [selectedReport, period]);

  const handleExportCSV = () => {
    if (!reportData) return;
    const jsonString = JSON.stringify(reportData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Azera_${selectedReport}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  const activeDef = REPORT_DEFINITIONS.find((r) => r.id === selectedReport) || REPORT_DEFINITIONS[0];

  // In-table search filter
  const filteredRecords = useMemo(() => {
    if (!reportData?.records) return [];
    if (!searchTerm.trim()) return reportData.records;
    const term = searchTerm.toLowerCase();
    return reportData.records.filter((row) =>
      Object.values(row).some((val) => {
        if (typeof val === 'string') return val.toLowerCase().includes(term);
        if (typeof val === 'object' && val?.label) return val.label.toLowerCase().includes(term);
        return false;
      })
    );
  }, [reportData?.records, searchTerm]);

  // Color helper for semantic status dots
  const getBadgeDotColor = (color) => {
    switch (color) {
      case 'emerald':
        return 'bg-emerald-500';
      case 'blue':
      case 'sky':
      case 'indigo':
        return 'bg-blue-500';
      case 'amber':
        return 'bg-amber-500';
      case 'rose':
        return 'bg-rose-500';
      default:
        return 'bg-slate-400';
    }
  };

  return (
    <div className="space-y-5 pb-12 animate-fade-in text-slate-800">
      {/* Executive Intelligence Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Reports & Analytics
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            10 authoritative governance reports compiled from real-time database ledgers, verified revenue records, and operational milestones.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start md:self-center shrink-0">
          <button
            onClick={() => loadReport(true)}
            disabled={refreshing}
            className="p-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 hover:text-slate-900 transition-colors cursor-pointer shadow-2xs disabled:opacity-60"
            title="Refresh Report Telemetry"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#F20047]' : ''}`} />
          </button>

          <button
            onClick={handleExportCSV}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-700 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export Data</span>
          </button>

          <button
            onClick={handlePrint}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Main Container: Report Directory (Left) + Report Display Workspace (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: 10 Standard Reports Directory + Governance Grounding */}
        <div className="lg:col-span-4 xl:col-span-3 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-2xs space-y-1.5">
            <div className="px-3 py-2 flex items-center justify-between border-b border-slate-100 pb-2.5 mb-1">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                Standard Reports Directory
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[9px] font-bold text-slate-600">
                10 Standard
              </span>
            </div>

            <div className="space-y-1">
              {REPORT_DEFINITIONS.map((r) => {
                const isSelected = selectedReport === r.id;
                const IconComponent = r.icon;

                return (
                  <button
                    key={r.id}
                    onClick={() => setSelectedReport(r.id)}
                    className={`w-full text-left p-2.5 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-between gap-2.5 group ${
                      isSelected
                        ? 'bg-[#FFF0F4] text-[#F20047] font-bold border border-rose-200 shadow-2xs'
                        : 'text-slate-700 hover:bg-slate-50 border border-transparent font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[#F20047] text-white shadow-2xs shadow-rose-500/20'
                            : 'bg-slate-100 text-slate-500 group-hover:text-slate-800'
                        }`}
                      >
                        <IconComponent className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs leading-snug">
                          <span className="text-[10px] font-mono mr-1.5 opacity-60">
                            {r.num}.
                          </span>
                          <span>{r.name}</span>
                        </div>
                      </div>
                    </div>

                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                        isSelected ? 'text-[#F20047] translate-x-0.5' : 'text-slate-300 opacity-0 group-hover:opacity-100'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Audit & Governance Compliance Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
              <div className="p-1 rounded-lg bg-emerald-50 text-emerald-700">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <div>
                <h4 className="text-[11px] font-black text-slate-900 uppercase tracking-wider">
                  Audit Grounding
                </h4>
                <p className="text-[9px] text-slate-400">Strict database ledger fidelity</p>
              </div>
            </div>

            <div className="space-y-2 text-[11px]">
              <div className="flex items-center justify-between py-1 border-b border-slate-50">
                <span className="text-slate-500">Telemetry Origin</span>
                <span className="font-bold text-slate-800">Production MySQL</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-50">
                <span className="text-slate-500">Revenue Rule</span>
                <span className="font-bold text-emerald-700">Verified Only</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-50">
                <span className="text-slate-500">Audit Authority</span>
                <span className="font-bold text-slate-800">Exec. Administration</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-500">Reporting Engine</span>
                <span className="font-mono text-slate-600">SRS v1.2 Standard</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Report Display Workspace */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-4">
          {/* Active Report Header Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-[#F20047] bg-rose-50 px-2 py-0.5 rounded-md border border-rose-100">
                  {activeDef.num}
                </span>
                <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                  {reportData?.title || activeDef.name}
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-xl">
                {reportData?.description || activeDef.shortDesc}
              </p>
            </div>

            {/* Period Filter */}
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 shrink-0">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs font-bold text-slate-600">Period:</span>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="bg-transparent border-none text-xs font-bold text-slate-900 focus:outline-none cursor-pointer"
              >
                <option value="ALL">All Time Recorded</option>
                <option value="MONTH">Current Month</option>
                <option value="QUARTER">Current Quarter</option>
                <option value="YEAR">Current Fiscal Year</option>
              </select>
            </div>
          </div>

          {/* Report Body Content */}
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-16 text-center shadow-2xs space-y-3">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[#F20047]" />
              <p className="text-sm font-bold text-slate-800">Compiling Report Telemetry...</p>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Querying authoritative enterprise tables and calculating compliance statistics.
              </p>
            </div>
          ) : error ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center shadow-2xs space-y-3">
              <AlertTriangle className="w-8 h-8 text-[#F20047] mx-auto" />
              <p className="text-sm font-bold text-slate-800">Failed to load report</p>
              <p className="text-xs text-rose-600">{error}</p>
              <button
                onClick={() => loadReport(true)}
                className="mt-2 px-4 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : !reportData ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center text-slate-400 text-xs shadow-2xs">
              No report data available for the selected criteria.
            </div>
          ) : (
            <div className="space-y-4">
              {/* 1. Executive Summary KPI Cards */}
              {reportData.metrics && (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {Object.entries(reportData.metrics).map(([key, item]) => {
                    const val = typeof item === 'object' && item !== null ? item.value : item;
                    const lbl = typeof item === 'object' && item !== null ? item.label : key.replace(/([A-Z])/g, ' $1');
                    const sub = typeof item === 'object' && item !== null ? item.subtext : null;

                    return (
                      <div
                        key={key}
                        className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-1.5 hover:border-slate-300 transition-colors"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                            {lbl}
                          </span>
                        </div>
                        <div className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                          {val}
                        </div>
                        {sub && (
                          <div className="text-[11px] text-slate-400 truncate flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                            <span>{sub}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 2. Visual Funnel or Distribution Slices */}
              {reportData.funnel && (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#F20047]" />
                      <span>{reportData.funnelTitle || 'Conversion Pipeline Funnel'}</span>
                    </h3>
                    <span className="text-[11px] text-slate-400 font-medium">Stage Retention Rate</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
                    {reportData.funnel.map((stage, idx) => (
                      <div key={stage.stage} className="p-3 bg-slate-50/80 rounded-xl border border-slate-100 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-700 truncate">{stage.stage}</span>
                          <span className="font-mono font-bold text-slate-900">{stage.pct}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-900 rounded-full transition-all duration-500"
                            style={{ width: `${Math.max(5, stage.pct)}%` }}
                          />
                        </div>
                        <div className="text-[11px] text-slate-400 font-medium">
                          {stage.count} Bookings in stage
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {reportData.distribution && (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Layers className="w-4 h-4 text-slate-700" />
                      <span>{reportData.distributionTitle || 'Distribution Analysis'}</span>
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 pt-1">
                    {reportData.distribution.map((item) => (
                      <div key={item.category} className="p-3 bg-slate-50/80 rounded-xl border border-slate-100 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800 truncate">{item.category}</span>
                          <span className="font-mono font-black text-slate-700">{item.percentage}%</span>
                        </div>
                        <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-800 rounded-full transition-all duration-700"
                            style={{ width: `${Math.max(5, item.percentage)}%` }}
                          />
                        </div>
                        <div className="text-[11px] text-slate-400 font-medium">
                          {item.count}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Authoritative Records Table */}
              {reportData.columns && reportData.records && (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden space-y-0">
                  {/* Table Toolbar: Filter Search + Record Counter */}
                  <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50/60">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">Report Records Ledger</span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[11px] font-bold">
                        {filteredRecords.length} records
                      </span>
                    </div>

                    <div className="relative max-w-xs">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Search report records..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-slate-400"
                      />
                    </div>
                  </div>

                  {/* Records Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                          {reportData.columns.map((col) => (
                            <th key={col.key} className="py-3 px-4 font-extrabold text-slate-500">
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {filteredRecords.length === 0 ? (
                          <tr>
                            <td colSpan={reportData.columns.length} className="py-12 text-center text-slate-400">
                              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                              <p className="text-xs font-bold text-slate-600">No records found</p>
                              <p className="text-[11px] text-slate-400">
                                {searchTerm ? 'No results match your active search filter.' : 'No records logged in database.'}
                              </p>
                            </td>
                          </tr>
                        ) : (
                          filteredRecords.map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                              {reportData.columns.map((col) => {
                                const val = row[col.key];

                                // Reference Column
                                if (col.key === 'reference' || col.key === 'bookingRef') {
                                  return (
                                    <td key={col.key} className="py-3.5 px-4 font-mono font-bold text-slate-800 text-[11px] whitespace-nowrap">
                                      <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200/60">
                                        {val || '—'}
                                      </span>
                                    </td>
                                  );
                                }

                                // Status Badge Column
                                if (col.key === 'statusBadge' || (typeof val === 'object' && val?.label)) {
                                  const badge = typeof val === 'object' && val !== null ? val : { label: String(val), color: 'slate' };
                                  return (
                                    <td key={col.key} className="py-3.5 px-4 whitespace-nowrap">
                                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                                        <span className={`w-1.5 h-1.5 rounded-full ${getBadgeDotColor(badge.color)} shrink-0`} />
                                        <span>{badge.label}</span>
                                      </span>
                                    </td>
                                  );
                                }

                                // Date Column
                                if (col.key.toLowerCase().includes('date')) {
                                  return (
                                    <td key={col.key} className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-600">
                                      <div className="flex items-center gap-1.5">
                                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        <span>{val || '—'}</span>
                                      </div>
                                    </td>
                                  );
                                }

                                // Currency / Budget Column
                                if (col.key.toLowerCase().includes('budget') || col.key.toLowerCase().includes('amount') || col.key.toLowerCase().includes('cost') || col.key.toLowerCase().includes('revenue')) {
                                  return (
                                    <td key={col.key} className="py-3.5 px-4 whitespace-nowrap font-extrabold text-slate-900">
                                      {val || '—'}
                                    </td>
                                  );
                                }

                                // Star Rating Column
                                if (col.key === 'ratingStars') {
                                  return (
                                    <td key={col.key} className="py-3.5 px-4 whitespace-nowrap text-amber-500 font-bold tracking-widest text-sm">
                                      {val || '★★★★★'}
                                    </td>
                                  );
                                }

                                // Customer / Title / Standard text
                                return (
                                  <td key={col.key} className="py-3.5 px-4 max-w-xs truncate font-medium text-slate-800">
                                    {val || '—'}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Audit Signature Footer */}
                  <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400 bg-slate-50/50">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Certified Azera Enterprise Management Report • Data Grounded in Production DB</span>
                    </div>
                    <span>Generated on {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
