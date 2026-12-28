import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  DollarSign,
  CreditCard,
  AlertTriangle,
  TrendingUp,
  Receipt,
  RotateCcw,
  Building,
  CheckCircle2,
  Calendar,
  Filter,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Info
} from 'lucide-react';

export default function AdminFinancialOverviewPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const paymentsPageSize = 8;

  const loadData = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const res = await api.getAdminFinance();
      if (res?.data) {
        setData(res.data);
      }
    } catch (err) {
      console.error('Error loading financial overview:', err);
      setError(err.message || 'Unable to retrieve financial overview.');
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

  const summary = data?.summary || {};
  const revenueByEventType = data?.revenueByEventType || {};
  const verifiedPaymentsList = data?.verifiedPaymentsList || [];
  const outstandingBalancesList = data?.outstandingBalancesList || [];
  const partnerAgreedList = data?.partnerAgreedList || [];

  const totalPayments = verifiedPaymentsList.length;
  const paymentsTotalPages = Math.max(1, Math.ceil(totalPayments / paymentsPageSize));
  const paginatedPayments = verifiedPaymentsList.slice(
    (paymentsPage - 1) * paymentsPageSize,
    paymentsPage * paymentsPageSize
  );

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-slate-800">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Financial Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Read-only financial performance monitoring, verified revenues, ledger balances, and vendor commitments.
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

      {/* Governance & Segregation Notice */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-slate-900">Segregation of Financial Duties & Governance Policy</p>
          <p className="text-slate-600 leading-relaxed">
            The <strong>Finance Officer</strong> is solely responsible for verifying customer payments, managing transaction ledgers, and issuing official digital receipts. Executive Administration maintains read-only audit visibility and authorizes exceptional refunds or adjustments when required.
          </p>
        </div>
      </div>

      {/* 6 Financial Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* 1. Total Verified Revenue */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Verified Revenue</span>
          <div className="text-lg font-bold text-slate-900 mt-1 truncate">
            {formatETB(summary.totalVerifiedRevenue)}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Audited real collections</span>
        </div>

        {/* 2. Customer Payments */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Customer Payments</span>
          <div className="text-lg font-bold text-slate-900 mt-1 truncate">
            {formatETB(summary.totalCustomerPayments)}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Bank & Telebirr verified</span>
        </div>

        {/* 3. Outstanding Balances */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Outstanding Balances</span>
          <div className="text-lg font-bold text-slate-900 mt-1 truncate">
            {formatETB(summary.totalOutstandingBalances)}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Pending contract dues</span>
        </div>

        {/* 4. Verified Refunds */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Verified Refunds</span>
          <div className="text-lg font-bold text-slate-900 mt-1 truncate">
            {formatETB(summary.totalVerifiedRefunds)}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Processed reimbursements</span>
        </div>

        {/* 5. Approved Adjustments */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Approved Adjustments</span>
          <div className="text-lg font-bold text-slate-900 mt-1 truncate">
            {formatETB(summary.totalAdjustments)}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Credit notes & fees</span>
        </div>

        {/* 6. Partner Agreed Costs */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Partner Agreed Costs</span>
          <div className="text-lg font-bold text-slate-900 mt-1 truncate">
            {formatETB(summary.totalPartnerAgreedCosts)}
          </div>
          <span className="text-[10px] text-slate-400 mt-0.5 block">External agreements</span>
        </div>
      </div>

      {/* Grid: Revenue by Category & Outstanding Balances */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue by Event Type */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Verified Revenue by Event Category
            </h2>
          </div>

          <div className="mt-4 space-y-3">
            {Object.keys(revenueByEventType).length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs">No category revenue recorded.</div>
            ) : (
              Object.entries(revenueByEventType).map(([type, amount]) => {
                const total = summary.totalVerifiedRevenue || 1;
                const pct = Math.round((amount / total) * 100);
                return (
                  <div key={type} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">{type}</span>
                      <span className="font-black text-slate-900">
                        {formatETB(amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Outstanding Receivables by Booking */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Major Outstanding Balances
            </h2>
          </div>

          <div className="mt-4 divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {outstandingBalancesList.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs">No outstanding balances recorded.</div>
            ) : (
              outstandingBalancesList.map((item) => (
                <div key={item.bookingId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-800">{item.bookingRef}</span>
                      <span className="font-semibold text-slate-900 truncate">{item.customerName}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Contract: {formatETB(item.contractTotal)} • Paid: {formatETB(item.verifiedPaid)}
                    </div>
                  </div>
                  <div className="font-black text-amber-800 text-sm shrink-0">
                    {formatETB(item.balanceDue)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Verified Transactions Oversight Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-slate-600" />
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
              Audited Customer Payments Ledger
            </h3>
          </div>
          <span className="text-[11px] text-slate-400 font-medium">Reconciled via Bank & Telebirr</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Transaction Ref</th>
                <th className="py-3 px-4">Booking Ref</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4">Verified By</th>
                <th className="py-3 px-4">Verified Date</th>
                <th className="py-3 px-4">Audit Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {verifiedPaymentsList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No verified payment records found.
                  </td>
                </tr>
              ) : (
                paginatedPayments.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-800">{tx.reference}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{tx.bookingRef || 'N/A'}</td>
                    <td className="py-3 px-4 font-black text-slate-900">{formatETB(tx.amount)}</td>
                    <td className="py-3 px-4 text-slate-600 font-medium">{tx.method}</td>
                    <td className="py-3 px-4 text-slate-700">{tx.verifiedBy}</td>
                    <td className="py-3 px-4 text-slate-500">{formatDate(tx.verifiedAt)}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Verified
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Audited Payments Ledger Pagination Controls */}
        {!loading && verifiedPaymentsList.length > 0 && (
          <div className="p-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              Showing <strong className="text-slate-800">{verifiedPaymentsList.length === 0 ? 0 : (paymentsPage - 1) * paymentsPageSize + 1}</strong>–
              <strong className="text-slate-800">{Math.min(paymentsPage * paymentsPageSize, totalPayments)}</strong> of{' '}
              <strong className="text-slate-800">{totalPayments}</strong> audited payments
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={paymentsPage <= 1}
                onClick={() => setPaymentsPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Previous
              </button>
              {Array.from({ length: paymentsTotalPages }, (_, i) => i + 1).map((pNum) => (
                <button
                  key={pNum}
                  onClick={() => setPaymentsPage(pNum)}
                  className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    paymentsPage === pNum
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {pNum}
                </button>
              ))}
              <button
                disabled={paymentsPage >= paymentsTotalPages}
                onClick={() => setPaymentsPage((p) => Math.min(paymentsTotalPages, p + 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

