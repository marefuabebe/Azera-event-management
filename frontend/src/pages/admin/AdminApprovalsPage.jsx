import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Clock,
  Search,
  Filter,
  MessageSquare,
  FileText,
  DollarSign,
  ChevronRight,
  Eye,
  Check,
  X,
  AlertTriangle,
  Send,
  Building,
  User,
  ExternalLink,
  RefreshCw
} from 'lucide-react';

export default function AdminApprovalsPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [approvals, setApprovals] = useState([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, approved: 0, rejected: 0, infoRequested: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState('PENDING'); // 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'INFO_REQUESTED'
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Drawer
  const [selectedApproval, setSelectedApproval] = useState(null);
  const [drawerOpen, setDetailsDrawerOpen] = useState(false);
  const [decisionModal, setDecisionModal] = useState({ open: false, type: 'APPROVE', approval: null });
  const [decisionComment, setDecisionComment] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);

  // Comment inside drawer
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const loadApprovals = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (typeFilter !== 'ALL') params.append('type', typeFilter);

      const res = await api.getApprovals(`?${params.toString()}`);
      if (res?.data) {
        setApprovals(res.data.approvals || []);
        if (res.data.counts) {
          setCounts(res.data.counts);
        }
      }
    } catch (err) {
      console.error('Failed to load approvals:', err);
      setError(err.message || 'Unable to retrieve approval requests.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadApprovals();
  }, [statusFilter, typeFilter]);

  const handleOpenDrawer = async (item) => {
    try {
      const res = await api.getApprovalById(item.id);
      setSelectedApproval(res?.data || item);
      setDetailsDrawerOpen(true);
    } catch {
      setSelectedApproval(item);
      setDetailsDrawerOpen(true);
    }
  };

  const handleOpenDecisionModal = (type, approval) => {
    setDecisionModal({ open: true, type, approval });
    setDecisionComment('');
  };

  const handleSubmitDecision = async () => {
    if (!decisionModal.approval) return;
    try {
      setSubmittingDecision(true);
      const decisionMap = {
        APPROVE: 'APPROVED',
        REJECT: 'REJECTED',
        INFO: 'INFO_REQUESTED'
      };

      await api.decideApproval(decisionModal.approval.id, {
        decision: decisionMap[decisionModal.type],
        comment: decisionComment.trim()
      });

      toast.success(
        `Request ${decisionModal.approval.reference} has been ${
          decisionModal.type === 'APPROVE'
            ? 'approved'
            : decisionModal.type === 'REJECT'
            ? 'rejected'
            : 'sent for additional information'
        }.`
      );

      setDecisionModal({ open: false, type: 'APPROVE', approval: null });
      setDetailsDrawerOpen(false);
      loadApprovals(true);
    } catch (err) {
      toast.error(err.message || 'Failed to submit executive decision.');
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentInput.trim() || !selectedApproval) return;
    try {
      setSubmittingComment(true);
      const res = await api.addApprovalComment(selectedApproval.id, {
        comment: commentInput.trim()
      });
      setSelectedApproval(res.data);
      setCommentInput('');
      toast.success('Management comment recorded.');
      loadApprovals(true);
    } catch (err) {
      toast.error(err.message || 'Failed to add comment.');
    } finally {
      setSubmittingComment(false);
    }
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
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  // Filtered list
  const filteredApprovals = approvals.filter((app) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      app.reference.toLowerCase().includes(q) ||
      app.description.toLowerCase().includes(q) ||
      app.reason.toLowerCase().includes(q) ||
      app.requestedBy?.fullName?.toLowerCase().includes(q) ||
      app.bookingRef?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 pb-12 animate-fade-in text-slate-800">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Approval Requests
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Review and decide on decisions exceeding operational limits submitted by Coordinators and Finance Officers.
          </p>
        </div>

        <button
          onClick={() => loadApprovals(true)}
          disabled={refreshing}
          className="p-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer self-start md:self-center flex items-center gap-1.5 text-xs font-bold"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#B95650]' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200/80 pb-2 overflow-x-auto [scrollbar-width:none]">
        {[
          { key: 'PENDING', label: 'Pending Review', count: counts.pending, color: 'text-amber-700 bg-amber-50 border-amber-200' },
          { key: 'APPROVED', label: 'Approved', count: counts.approved, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
          { key: 'REJECTED', label: 'Rejected', count: counts.rejected, color: 'text-rose-700 bg-rose-50 border-rose-200' },
          { key: 'INFO_REQUESTED', label: 'Info Requested', count: counts.infoRequested, color: 'text-blue-700 bg-blue-50 border-blue-200' },
          { key: 'ALL', label: 'All Requests', count: counts.total, color: 'text-slate-700 bg-slate-100 border-slate-200' }
        ].map((tab) => {
          const isActive = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white hover:bg-slate-50 text-slate-600 border border-slate-200/70'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  isActive ? 'bg-slate-800 text-white' : tab.color
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Search */}
        <div className="relative w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by reference, submitter, description..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </div>

        {/* Type Filter */}
        <div className="w-full sm:w-auto flex items-center gap-2">
          <label className="text-xs font-bold text-slate-500 shrink-0">Type:</label>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full sm:w-auto bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Categories</option>
            <option value="Exceptional Customer Discount">Exceptional Customer Discount</option>
            <option value="Major Expense">Major Expense</option>
            <option value="Exceptional Partner Commitment">Exceptional Partner Commitment</option>
            <option value="Unusual Cancellation">Unusual Cancellation</option>
            <option value="Exceptional Refund">Exceptional Refund</option>
            <option value="Exceptional Contract Change">Exceptional Contract Change</option>
            <option value="Other Management Decision">Other Management Decision</option>
          </select>
        </div>
      </div>

      {/* Requests List */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden divide-y divide-slate-100">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#B95650] mb-2" />
            Loading approval queue...
          </div>
        ) : filteredApprovals.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-2">
            <ShieldCheck className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              {approvals.length === 0 ? 'No approval requests pending' : 'No requests match your filter'}
            </p>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              {approvals.length === 0
                ? 'When coordinators or finance officers request policy exceptions, discounts, or major expenses, they will appear here for executive sign-off.'
                : 'All submissions in this category have been processed.'}
            </p>
          </div>
        ) : (
          filteredApprovals.map((req) => {
            const isSelfRequest = req.requestedBy?.id === user?.id;

            return (
              <div
                key={req.id}
                className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-mono text-xs font-black text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      {req.reference}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {req.type}
                    </span>
                    {req.amount && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {formatETB(req.amount)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          req.status === 'APPROVED'
                            ? 'bg-emerald-500'
                            : req.status === 'REJECTED'
                            ? 'bg-rose-500'
                            : req.status === 'INFO_REQUESTED'
                            ? 'bg-blue-500'
                            : 'bg-amber-500'
                        }`}
                      />
                      <span>
                        {req.status === 'APPROVED'
                          ? 'Approved'
                          : req.status === 'REJECTED'
                          ? 'Rejected'
                          : req.status === 'INFO_REQUESTED'
                          ? 'Info Requested'
                          : 'Pending Review'}
                      </span>
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-900 line-clamp-1">{req.description}</h3>
                  <p className="text-xs text-slate-600 line-clamp-1">
                    <strong className="text-slate-700 font-semibold">Reason:</strong> {req.reason}
                  </p>

                  <div className="flex items-center gap-3 text-[11px] text-slate-400 pt-0.5 flex-wrap">
                    <span>
                      Submitted by <strong className="text-slate-700 font-bold">{req.requestedBy?.fullName}</strong> (
                      {req.requestedBy?.role})
                    </span>
                    <span>•</span>
                    <span>{formatDate(req.createdAt)}</span>
                    {req.bookingRef && (
                      <>
                        <span>•</span>
                        <span className="font-mono text-slate-600">Event: {req.bookingRef}</span>
                      </>
                    )}
                    {req.comments?.length > 0 && (
                      <>
                        <span>•</span>
                        <span className="flex items-center gap-1 text-slate-500">
                          <MessageSquare className="w-3 h-3" />
                          {req.comments.length} comment{req.comments.length > 1 ? 's' : ''}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    onClick={() => handleOpenDrawer(req)}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    <span>Details</span>
                  </button>

                  {req.status === 'PENDING' && (
                    <>
                      {isSelfRequest ? (
                        <span className="text-[11px] text-slate-400 italic font-medium px-2">
                          Self-approval not allowed
                        </span>
                      ) : (
                        <>
                          <button
                            onClick={() => handleOpenDecisionModal('APPROVE', req)}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            onClick={() => handleOpenDecisionModal('REJECT', req)}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-[#B95650] border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Details & Discussion Drawer */}
      {drawerOpen && selectedApproval && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-2xs animate-fade-in">
          <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col overflow-hidden animate-slide-left">
            {/* Drawer Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-sm text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                    {selectedApproval.reference}
                  </span>
                  <span className="text-xs font-bold text-slate-600">{selectedApproval.type}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">Submitted on {formatDate(selectedApproval.createdAt)}</p>
              </div>
              <button
                onClick={() => setDetailsDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Status Banner */}
              <div
                className={`p-3.5 rounded-xl border flex items-center justify-between ${
                  selectedApproval.status === 'APPROVED'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : selectedApproval.status === 'REJECTED'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : selectedApproval.status === 'INFO_REQUESTED'
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" />
                  <span className="text-xs font-black uppercase tracking-wider">
                    Status: {selectedApproval.status === 'INFO_REQUESTED' ? 'Information Requested' : selectedApproval.status}
                  </span>
                </div>
                {selectedApproval.decidedAt && (
                  <span className="text-[11px] font-medium">Decided {formatDate(selectedApproval.decidedAt)}</span>
                )}
              </div>

              {/* Overview Details */}
              <div className="space-y-3 bg-slate-50 rounded-xl p-4 border border-slate-200/80">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Description</label>
                  <p className="text-xs font-bold text-slate-900 mt-0.5">{selectedApproval.description}</p>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Justification & Reason</label>
                  <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">{selectedApproval.reason}</p>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/60 text-xs">
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase font-bold block">Requested By</span>
                    <span className="font-bold text-slate-800">{selectedApproval.requestedBy?.fullName}</span>
                    <span className="text-[10px] text-slate-500 block">({selectedApproval.requestedBy?.role})</span>
                  </div>

                  {selectedApproval.amount && (
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Requested Amount</span>
                      <span className="font-black text-emerald-700 text-sm">{formatETB(selectedApproval.amount)}</span>
                    </div>
                  )}

                  {selectedApproval.bookingRef && (
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Related Event</span>
                      <span className="font-mono font-bold text-slate-800">{selectedApproval.bookingRef}</span>
                    </div>
                  )}

                  {selectedApproval.decidedBy && (
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Decided By</span>
                      <span className="font-bold text-slate-800">{selectedApproval.decidedBy?.fullName}</span>
                      <span className="text-[10px] text-slate-500 block">Executive Administration</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Supporting Documents */}
              {selectedApproval.supportingDocs && selectedApproval.supportingDocs.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-900 uppercase tracking-wider block">
                    Supporting Documents
                  </label>
                  <div className="space-y-1.5">
                    {selectedApproval.supportingDocs.map((doc, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg border border-slate-200 bg-white flex items-center justify-between text-xs font-medium"
                      >
                        <div className="flex items-center gap-2 text-slate-700">
                          <FileText className="w-4 h-4 text-slate-400" />
                          <span>{doc.name || `Document ${idx + 1}`}</span>
                        </div>
                        {doc.url && (
                          <a
                            href={doc.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#B95650] font-bold hover:underline flex items-center gap-1 text-[11px]"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Audit & Discussion Comments Thread */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <label className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-slate-500" />
                  <span>Executive Review Thread ({selectedApproval.comments?.length || 0})</span>
                </label>

                <div className="space-y-2.5 max-h-60 overflow-y-auto">
                  {(!selectedApproval.comments || selectedApproval.comments.length === 0) ? (
                    <div className="p-3 text-center text-slate-400 text-xs bg-slate-50 rounded-xl">
                      No management comments yet.
                    </div>
                  ) : (
                    selectedApproval.comments.map((c) => (
                      <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800">{c.authorName}</span>
                          <span className="text-[10px] text-slate-400">{formatDate(c.createdAt)}</span>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{c.message}</p>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Comment Input */}
                <form onSubmit={handleAddComment} className="flex gap-2 pt-2">
                  <input
                    type="text"
                    placeholder="Add an executive comment or clarification note..."
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={submittingComment || !commentInput.trim()}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
                  >
                    <Send className="w-3 h-3" />
                    <span>Post</span>
                  </button>
                </form>
              </div>
            </div>

            {/* Drawer Footer Actions */}
            {selectedApproval.status === 'PENDING' && (
              <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
                <button
                  onClick={() => handleOpenDecisionModal('INFO', selectedApproval)}
                  className="px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-blue-600" />
                  <span>Request Info</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleOpenDecisionModal('REJECT', selectedApproval)}
                    className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-[#B95650] border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    Reject
                  </button>
                  <button
                    onClick={() => handleOpenDecisionModal('APPROVE', selectedApproval)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer"
                  >
                    Approve Request
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Decision Confirmation Modal */}
      {decisionModal.open && decisionModal.approval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs animate-fade-in">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {decisionModal.type === 'APPROVE'
                  ? 'Confirm Management Approval'
                  : decisionModal.type === 'REJECT'
                  ? 'Reject Approval Request'
                  : 'Request Additional Information'}
              </h3>
              <button
                onClick={() => setDecisionModal({ open: false, type: 'APPROVE', approval: null })}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              You are recording an authoritative management decision for{' '}
              <strong className="font-mono text-slate-900">{decisionModal.approval.reference}</strong> (
              {decisionModal.approval.type}).
            </p>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Executive Note / Rationale {decisionModal.type !== 'APPROVE' ? '*' : '(Optional)'}
              </label>
              <textarea
                rows={3}
                required={decisionModal.type !== 'APPROVE'}
                value={decisionComment}
                onChange={(e) => setDecisionComment(e.target.value)}
                placeholder="Document your management rationale for the audit log..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDecisionModal({ open: false, type: 'APPROVE', approval: null })}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitDecision}
                disabled={submittingDecision || (decisionModal.type !== 'APPROVE' && !decisionComment.trim())}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-50 ${
                  decisionModal.type === 'APPROVE'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : decisionModal.type === 'REJECT'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {submittingDecision
                  ? 'Recording...'
                  : decisionModal.type === 'APPROVE'
                  ? 'Confirm Approval'
                  : decisionModal.type === 'REJECT'
                  ? 'Confirm Rejection'
                  : 'Submit Request'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

