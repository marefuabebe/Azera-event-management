import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import {
  Users,
  UserPlus,
  Search,
  Filter,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Phone,
  Mail,
  Edit2,
  Check,
  X,
  AlertTriangle,
  RefreshCw,
  User
} from 'lucide-react';

export default function AdminEmployeeManagementPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [employees, setEmployees] = useState([]);
  const [counts, setCounts] = useState({ total: 0, active: 0, employees: 0, customers: 0, coordinators: 0, finance: 0, staff: 0, admins: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Filters & Pagination
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'COORDINATOR',
    password: ''
  });
  const [submittingCreate, setSubmittingCreate] = useState(false);

  const [editModal, setEditModal] = useState({ open: false, employee: null });
  const [editForm, setEditForm] = useState({ fullName: '', phone: '', role: '', status: '' });
  const [submittingEdit, setSubmittingEdit] = useState(false);

  const loadEmployees = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (roleFilter !== 'ALL') params.append('role', roleFilter);
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (search.trim()) params.append('search', search.trim());

      const res = await api.getAdminEmployees(`?${params.toString()}`);
      if (res?.data) {
        setEmployees(res.data.employees || []);
        if (res.data.counts) setCounts(res.data.counts);
      }
    } catch (err) {
      console.error('Error fetching employees:', err);
      setError(err.message || 'Unable to load employee directory.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setPage(1);
    loadEmployees();
  }, [roleFilter, statusFilter]);

  const totalEmployees = employees.length;
  const totalPages = Math.max(1, Math.ceil(totalEmployees / pageSize));
  const paginatedEmployees = employees.slice((page - 1) * pageSize, page * pageSize);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    try {
      setSubmittingCreate(true);
      await api.createEmployee(createForm);
      toast.success(`Account for ${createForm.fullName} created successfully.`);
      setCreateModalOpen(false);
      setCreateForm({ fullName: '', email: '', phone: '', role: 'COORDINATOR', password: '' });
      loadEmployees(true);
    } catch (err) {
      toast.error(err.message || 'Failed to create employee account.');
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleOpenEdit = (emp) => {
    setEditModal({ open: true, employee: emp });
    setEditForm({
      fullName: emp.fullName,
      phone: emp.phone !== 'N/A' ? emp.phone : '',
      role: emp.role,
      status: emp.status
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editModal.employee) return;
    try {
      setSubmittingEdit(true);
      await api.updateEmployee(editModal.employee.id, editForm);
      const isCust = editModal.employee.role === 'CUSTOMER';
      toast.success(isCust ? `Customer account details for ${editForm.fullName} updated.` : `Employee account for ${editForm.fullName} updated.`);
      setEditModal({ open: false, employee: null });
      loadEmployees(true);
    } catch (err) {
      toast.error(err.message || 'Failed to update account.');
    } finally {
      setSubmittingEdit(false);
    }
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
            User & Employee Management
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage company workforce credentials, assign role permissions, and oversee registered customer accounts.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-center">
          <button
            onClick={() => loadEmployees(true)}
            disabled={refreshing}
            className="p-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer"
            title="Refresh list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#B95650]' : ''}`} />
          </button>

          <button
            onClick={() => setCreateModalOpen(true)}
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer flex items-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Create Employee Account</span>
          </button>
        </div>
      </div>

      {/* Security Rule Callout */}
      <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center gap-3 text-xs text-slate-700">
        <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
        <p>
          <strong>Security Policy:</strong> Only Executive Administration can create employee accounts and manage internal roles. Customers create accounts via self-registration.
        </p>
      </div>

      {/* KPI Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase">All Users</span>
          <div className="text-xl font-black text-slate-900 mt-0.5">{counts.total}</div>
        </div>
        <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Workforce</span>
          <div className="text-xl font-black text-slate-800 mt-0.5">{counts.employees || 0}</div>
        </div>
        <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Customers</span>
          <div className="text-xl font-black text-[#B95650] mt-0.5">{counts.customers || 0}</div>
        </div>
        <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Coordinators</span>
          <div className="text-xl font-black text-blue-700 mt-0.5">{counts.coordinators}</div>
        </div>
        <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Finance</span>
          <div className="text-xl font-black text-emerald-700 mt-0.5">{counts.finance}</div>
        </div>
        <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase">Operations</span>
          <div className="text-xl font-black text-amber-700 mt-0.5">{counts.staff}</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search accounts by name, email, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </div>

        <div className="w-full sm:w-auto flex items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Accounts (All Users)</option>
            <option value="EMPLOYEES_ONLY">Company Workforce Only</option>
            <option value="CUSTOMER">Registered Customers</option>
            <option value="ADMIN_DIRECTOR">Executive Administration</option>
            <option value="COORDINATOR">Event Coordinator</option>
            <option value="FINANCE">Finance Officer</option>
            <option value="STAFF">Operations Staff</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>
      </div>

      {/* Employee List */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/70 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-3.5 px-4">Account Holder</th>
                <th className="py-3.5 px-4">Role</th>
                <th className="py-3.5 px-4">Contact</th>
                <th className="py-3.5 px-4">Workload / Activity</th>
                <th className="py-3.5 px-4">Registration</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#B95650] mb-2" />
                    Loading accounts...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No accounts found matching filters.
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full text-white font-bold flex items-center justify-center text-xs shrink-0 ${
                          emp.role === 'CUSTOMER' ? 'bg-[#B95650]' : emp.role === 'ADMIN_DIRECTOR' ? 'bg-purple-700' : 'bg-slate-800'
                        }`}>
                          {emp.fullName.charAt(0)}
                        </div>
                        <span>{emp.fullName}</span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {emp.role === 'CUSTOMER' ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FCECE8] text-[#B95650] border border-[#E8B5A6]/50">
                          Registered Customer
                        </span>
                      ) : emp.role === 'ADMIN_DIRECTOR' ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                          Executive Admin
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                          {emp.roleDisplay}
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="text-slate-700 flex items-center gap-1 font-medium">
                        <Mail className="w-3 h-3 text-slate-400" />
                        <span>{emp.email}</span>
                      </div>
                      <div className="text-slate-400 text-[10px] flex items-center gap-1 mt-0.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{emp.phone}</span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap text-slate-600 font-medium">
                      {emp.role === 'CUSTOMER'
                        ? `${emp.customerBookingsCount || 0} Bookings Placed`
                        : emp.role === 'COORDINATOR'
                        ? `${emp.coordinatedEventsCount} Events Coordinated`
                        : emp.role === 'STAFF'
                        ? `${emp.assignedTasksCount} Assigned Tasks`
                        : emp.role === 'ADMIN_DIRECTOR'
                        ? 'Full System Oversight'
                        : 'Payment Verification'}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap text-slate-500">
                      {formatDate(emp.registrationDate)}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200/70">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            emp.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        <span>{emp.status === 'ACTIVE' ? 'Active' : 'Inactive'}</span>
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => handleOpenEdit(emp)}
                        className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <Edit2 className="w-3 h-3 text-slate-500" />
                        <span>Edit</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {!loading && employees.length > 0 && (
          <div className="p-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              Showing <strong className="text-slate-800">{employees.length === 0 ? 0 : (page - 1) * pageSize + 1}</strong>–
              <strong className="text-slate-800">{Math.min(page * pageSize, totalEmployees)}</strong> of{' '}
              <strong className="text-slate-800">{totalEmployees}</strong> accounts
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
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
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create Employee Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs animate-fade-in">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">Create Employee Account</h3>
              <button onClick={() => setCreateModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Legal Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Almaz Bekele"
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Company Email Address *</label>
                <input
                  type="email"
                  required
                  placeholder="e.g., almaz@azeraevents.com"
                  value={createForm.email}
                  onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  placeholder="e.g., +251 911 000 000"
                  value={createForm.phone}
                  onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Assign Role *</label>
                <select
                  required
                  value={createForm.role}
                  onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                >
                  <option value="COORDINATOR">Event Coordinator (Planning, Bookings, Contracts)</option>
                  <option value="FINANCE">Finance Officer (Payment Verification, Invoicing, Receipts)</option>
                  <option value="STAFF">Operations Staff (On-site Tasks, Run-sheets)</option>
                  <option value="ADMIN_DIRECTOR">Executive Administration (Management Oversight)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Initial Temporary Password *</label>
                <input
                  type="password"
                  required
                  placeholder="At least 6 characters"
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCreate}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
                >
                  {submittingCreate ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Account Modal (Differentiated for Customer vs Employee) */}
      {editModal.open && editModal.employee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-2xs animate-fade-in">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-slate-700" />
                <h3 className="text-base font-black text-slate-900">
                  {editModal.employee.role === 'CUSTOMER' ? 'Manage Customer Account' : 'Update Employee Account'}
                </h3>
              </div>
              <button
                onClick={() => setEditModal({ open: false, employee: null })}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Role Assignment</label>
                {editModal.employee.role === 'CUSTOMER' ? (
                  <div className="p-3 bg-slate-50 border border-slate-200/90 rounded-xl flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-[#B95650] shrink-0 mt-0.5" />
                    <div>
                      <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCECE8] text-[#B95650] border border-[#E8B5A6]/60 mb-1">
                        Registered Customer (Immutable)
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Customer roles originate via client self-registration and cannot be converted into employee accounts. To onboard a team member, create a separate company employee account.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div>
                    <select
                      value={editForm.role}
                      onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                    >
                      <option value="COORDINATOR">Event Coordinator (Planning & Bookings)</option>
                      <option value="FINANCE">Finance Officer (Payments & Invoicing)</option>
                      <option value="STAFF">Operations Staff (On-site Execution)</option>
                      <option value="ADMIN_DIRECTOR">Executive Administration (Full Management)</option>
                    </select>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Internal workforce role assignment. Internal roles cannot be demoted to customer accounts.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Account Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                >
                  <option value="ACTIVE">Active (Permitted)</option>
                  <option value="INACTIVE">Inactive (Suspended / Disabled)</option>
                </select>
                <p className="text-[10px] text-slate-400 mt-1">
                  Suspended accounts are blocked from logging into both customer and company portals.
                </p>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditModal({ open: false, employee: null })}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEdit}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {submittingEdit
                    ? 'Saving...'
                    : editModal.employee.role === 'CUSTOMER'
                    ? 'Save Customer Details'
                    : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

