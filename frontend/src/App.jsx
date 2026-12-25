import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';

// Layouts
import PublicLayout from './layouts/PublicLayout';
import CustomerLayout from './layouts/CustomerLayout';
import CompanyLayout from './layouts/CompanyLayout';

// Auth Protection
import ProtectedRoute from './components/auth/ProtectedRoute';
import RoleRoute from './components/auth/RoleRoute';

// Public Pages
import HomePage from './pages/HomePage';
import ServicesPage from './pages/ServicesPage';
import PackagesPage from './pages/PackagesPage';
import GalleryPage from './pages/GalleryPage';
import HowItWorksPage from './pages/HowItWorksPage';
import AboutPage from './pages/AboutPage';
import ContactPage from './pages/ContactPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import VerifyEmailPage from './pages/VerifyEmailPage';

// Customer Portal Pages
import CustomerDashboard from './pages/customer/CustomerDashboard';
import CustomerBookingsPage from './pages/customer/CustomerBookingsPage';
import CustomerConsultationsPage from './pages/customer/CustomerConsultationsPage';
import CustomerQuotationsPage from './pages/customer/CustomerQuotationsPage';
import CustomerContractsPage from './pages/customer/CustomerContractsPage';
import CustomerPaymentsPage from './pages/customer/CustomerPaymentsPage';
import PaymentResultPage from './pages/customer/PaymentResultPage';
import CustomerMessagesPage from './pages/customer/CustomerMessagesPage';
import CustomerNotificationsPage from './pages/customer/CustomerNotificationsPage';
import CustomerReviewsPage from './pages/customer/CustomerReviewsPage';
import CustomerProfilePage from './pages/customer/CustomerProfilePage';
import CustomerSupportPage from './pages/customer/CustomerSupportPage';

// Company Portal Pages
import CompanyLoginPage from './pages/company/CompanyLoginPage';
import CompanyDashboardDispatcher from './pages/company/CompanyDashboardDispatcher';
import CoordinatorDashboard from './pages/company/CoordinatorDashboard';
import FinanceDashboard from './pages/company/FinanceDashboard';
import FinancePaymentsPage from './pages/company/FinancePaymentsPage';
import FinanceTransactionsPage from './pages/company/FinanceTransactionsPage';
import FinanceOutstandingBalancesPage from './pages/company/FinanceOutstandingBalancesPage';
import FinanceRefundsPage from './pages/company/FinanceRefundsPage';
import FinanceReportsPage from './pages/company/FinanceReportsPage';
import StaffDashboard from './pages/company/StaffDashboard';
import AdminDirectorDashboard from './pages/company/AdminDirectorDashboard';
// Executive Administration Portal Pages
import AdminExecutiveDashboard from './pages/admin/AdminExecutiveDashboard';
import AdminApprovalsPage from './pages/admin/AdminApprovalsPage';
import AdminBookingOversightPage from './pages/admin/AdminBookingOversightPage';
import AdminEventOversightPage from './pages/admin/AdminEventOversightPage';
import AdminFinancialOverviewPage from './pages/admin/AdminFinancialOverviewPage';
import AdminEmployeeManagementPage from './pages/admin/AdminEmployeeManagementPage';
import AdminPartnerOverviewPage from './pages/admin/AdminPartnerOverviewPage';
import AdminReportsPage from './pages/admin/AdminReportsPage';
import AdminAuditLogsPage from './pages/admin/AdminAuditLogsPage';
import AdminCompanySettingsPage from './pages/admin/AdminCompanySettingsPage';
import CompanyBookingsPage from './pages/company/CompanyBookingsPage';
import CompanyTasksPage from './pages/company/CompanyTasksPage';
import CompanyPartnersPage from './pages/company/CompanyPartnersPage';
import CompanyStaffPage from './pages/company/CompanyStaffPage';
import CompanyAuditLogsPage from './pages/company/CompanyAuditLogsPage';
import CompanyContractsPage from './pages/company/CompanyContractsPage';
import CompanyConsultationsPage from './pages/company/CompanyConsultationsPage';
import CompanyQuotationsPage from './pages/company/CompanyQuotationsPage';
import CompanyEventsPage from './pages/company/CompanyEventsPage';
import CompanyProfilePage from './pages/company/CompanyProfilePage';
import StaffTasksPage from './pages/company/StaffTasksPage';
import StaffEventsPage from './pages/company/StaffEventsPage';
import StaffSchedulePage from './pages/company/StaffSchedulePage';
import CompanyMessagesPage from './pages/company/CompanyMessagesPage';

// Role-based Dispatcher for Operational Tasks
function TasksPageDispatcher() {
  const { user } = useAuth();
  return user?.role === 'STAFF' ? <StaffTasksPage /> : <CompanyTasksPage />;
}

// Role-based Dispatcher for Operational Events
function EventsPageDispatcher() {
  const { user } = useAuth();
  return user?.role === 'STAFF' ? <StaffEventsPage /> : <CompanyEventsPage />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
        <Routes>
          {/* =========================================
              1. PUBLIC WEBSITE & CUSTOMER LOGIN
              ========================================= */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/services" element={<ServicesPage />} />
            <Route path="/packages" element={<PackagesPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/events" element={<GalleryPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/company/login" element={<CompanyLoginPage />} />
          </Route>

          {/* =========================================
              2. CUSTOMER PORTAL (/portal/*)
              ========================================= */}
          <Route
            path="/portal"
            element={
              <ProtectedRoute portalType="customer">
                <CustomerLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/portal/dashboard" replace />} />
            <Route path="dashboard" element={<CustomerDashboard />} />
            <Route path="bookings" element={<CustomerBookingsPage />} />
            <Route path="consultations" element={<CustomerConsultationsPage />} />
            <Route path="quotations" element={<CustomerQuotationsPage />} />
            <Route path="contracts" element={<CustomerContractsPage />} />
            <Route path="payments" element={<CustomerPaymentsPage />} />
            <Route path="payments/result" element={<PaymentResultPage />} />
            <Route path="payments/callback" element={<PaymentResultPage />} />
            <Route path="messages" element={<CustomerMessagesPage />} />
            <Route path="notifications" element={<CustomerNotificationsPage />} />
            <Route path="reviews" element={<CustomerReviewsPage />} />
            <Route path="profile" element={<CustomerProfilePage />} />
            <Route path="support" element={<CustomerSupportPage />} />
          </Route>

          {/* =========================================
              3. COMPANY ADMIN PORTAL (/company/*)
              ========================================= */}
          {/* Protected Company Portal with Role-based filtering */}
          <Route
            path="/company"
            element={
              <ProtectedRoute portalType="company">
                <CompanyLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/company/dashboard" replace />} />
            
            {/* Unified Dashboard Route: Dispatches to exact dashboard based on verified user role */}
            <Route path="dashboard" element={<CompanyDashboardDispatcher />} />

            {/* Bookings & Events: Coordinator, Admin, Finance */}
            <Route
              path="bookings"
              element={
                <RoleRoute allowedRoles={['COORDINATOR', 'ADMIN_DIRECTOR', 'FINANCE']}>
                  <CompanyBookingsPage />
                </RoleRoute>
              }
            />

            {/* Consultations: Coordinator & Admin */}
            <Route
              path="consultations"
              element={
                <RoleRoute allowedRoles={['COORDINATOR', 'ADMIN_DIRECTOR']}>
                  <CompanyConsultationsPage />
                </RoleRoute>
              }
            />

            {/* Quotations: Coordinator, Admin & Finance */}
            <Route
              path="quotations"
              element={
                <RoleRoute allowedRoles={['COORDINATOR', 'ADMIN_DIRECTOR', 'FINANCE']}>
                  <CompanyQuotationsPage />
                </RoleRoute>
              }
            />

            {/* Contracts: Coordinator & Admin */}
            <Route
              path="contracts"
              element={
                <RoleRoute allowedRoles={['COORDINATOR', 'ADMIN_DIRECTOR']}>
                  <CompanyContractsPage />
                </RoleRoute>
              }
            />

            {/* Partners: Coordinator, Admin, Finance */}
            <Route
              path="partners"
              element={
                <RoleRoute allowedRoles={['COORDINATOR', 'ADMIN_DIRECTOR', 'FINANCE']}>
                  <CompanyPartnersPage />
                </RoleRoute>
              }
            />

            {/* Events & Schedule: Staff, Coordinator, Admin Director, Finance */}
            <Route
              path="events"
              element={
                <RoleRoute allowedRoles={['STAFF', 'COORDINATOR', 'ADMIN_DIRECTOR', 'FINANCE']}>
                  <EventsPageDispatcher />
                </RoleRoute>
              }
            />

            {/* Operational Tasks: Staff, Coordinator, Admin */}
            <Route
              path="tasks"
              element={
                <RoleRoute allowedRoles={['STAFF', 'COORDINATOR', 'ADMIN_DIRECTOR']}>
                  <TasksPageDispatcher />
                </RoleRoute>
              }
            />

            {/* Personal Staff Duty Schedule (Calendar & Timeline) */}
            <Route
              path="schedule"
              element={
                <RoleRoute allowedRoles={['STAFF', 'COORDINATOR', 'ADMIN_DIRECTOR']}>
                  <StaffSchedulePage />
                </RoleRoute>
              }
            />

            {/* Deprecated Inventory route - Redirect to Dashboard */}
            <Route path="inventory" element={<Navigate to="/company/dashboard" replace />} />

            {/* Finance & Payments: Finance & Admin */}
            <Route
              path="finance"
              element={
                <RoleRoute allowedRoles={['FINANCE', 'ADMIN_DIRECTOR']}>
                  <FinanceDashboard />
                </RoleRoute>
              }
            />
            {/* Dedicated Finance Payments Page */}
            <Route
              path="finance/payments"
              element={
                <RoleRoute allowedRoles={['FINANCE', 'ADMIN_DIRECTOR']}>
                  <FinancePaymentsPage />
                </RoleRoute>
              }
            />
            {/* Dedicated Finance Transactions & Receipts Page */}
            <Route
              path="finance/transactions"
              element={
                <RoleRoute allowedRoles={['FINANCE', 'ADMIN_DIRECTOR']}>
                  <FinanceTransactionsPage />
                </RoleRoute>
              }
            />
            {/* Dedicated Finance Outstanding Balances Page */}
            <Route
              path="finance/balances"
              element={
                <RoleRoute allowedRoles={['FINANCE', 'ADMIN_DIRECTOR']}>
                  <FinanceOutstandingBalancesPage />
                </RoleRoute>
              }
            />
            {/* Dedicated Finance Refunds & Adjustments Page */}
            <Route
              path="finance/refunds"
              element={
                <RoleRoute allowedRoles={['FINANCE', 'ADMIN_DIRECTOR']}>
                  <FinanceRefundsPage />
                </RoleRoute>
              }
            />
            {/* Dedicated Finance Reports Page */}
            <Route
              path="finance/reports"
              element={
                <RoleRoute allowedRoles={['FINANCE', 'ADMIN_DIRECTOR']}>
                  <FinanceReportsPage />
                </RoleRoute>
              }
            />
            <Route path="finance/outstanding" element={<Navigate to="/company/finance/balances" replace />} />
            <Route path="finance/payables" element={<Navigate to="/company/finance" replace />} />
            <Route path="finance/partner-payments" element={<Navigate to="/company/finance" replace />} />
            <Route path="finance/test" element={<Navigate to="/company/finance" replace />} />
            <Route path="payments" element={<Navigate to="/company/finance/payments" replace />} />
            <Route path="transactions" element={<Navigate to="/company/finance/transactions" replace />} />
            <Route path="balances" element={<Navigate to="/company/finance/balances" replace />} />
            <Route path="refunds" element={<Navigate to="/company/finance/refunds" replace />} />
            <Route path="payables" element={<Navigate to="/company/finance" replace />} />
            <Route path="partner-payments" element={<Navigate to="/company/finance" replace />} />
            <Route path="test-transactions" element={<Navigate to="/company/finance" replace />} />

            {/* =========================================================
                EXECUTIVE ADMINISTRATION PORTAL (Strictly ADMIN_DIRECTOR)
                ========================================================= */}
            <Route
              path="admin/dashboard"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminExecutiveDashboard />
                </RoleRoute>
              }
            />
            <Route
              path="admin/approvals"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR', 'COORDINATOR', 'FINANCE']}>
                  <AdminApprovalsPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/bookings"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminBookingOversightPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/events"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminEventOversightPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/finance"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminFinancialOverviewPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/employees"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminEmployeeManagementPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/partners"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminPartnerOverviewPage />
                </RoleRoute>
              }
            />
            <Route path="admin/reports" element={<Navigate to="/company/admin/dashboard" replace />} />
            <Route
              path="admin/audit-logs"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminAuditLogsPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/notifications"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR', 'COORDINATOR', 'FINANCE', 'STAFF']}>
                  <CustomerNotificationsPage />
                </RoleRoute>
              }
            />
            <Route
              path="admin/settings"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminCompanySettingsPage />
                </RoleRoute>
              }
            />
            <Route path="admin" element={<Navigate to="/company/admin/dashboard" replace />} />
            <Route path="approvals" element={<Navigate to="/company/admin/approvals" replace />} />

            <Route path="reports" element={<Navigate to="/company/dashboard" replace />} />

            {/* Staff Accounts Management: Strictly Admin Director */}
            <Route
              path="staff"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminEmployeeManagementPage />
                </RoleRoute>
              }
            />

            {/* Company Settings: Strictly Admin Director */}
            <Route
              path="settings"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminCompanySettingsPage />
                </RoleRoute>
              }
            />

            {/* Audit Logs: Strictly Admin Director */}
            <Route
              path="audit-logs"
              element={
                <RoleRoute allowedRoles={['ADMIN_DIRECTOR']}>
                  <AdminAuditLogsPage />
                </RoleRoute>
              }
            />

            {/* Shared Operational Modules */}
            <Route path="messages" element={<CompanyMessagesPage />} />
            <Route path="notifications" element={<CustomerNotificationsPage />} />
            <Route path="profile" element={<CompanyProfilePage />} />
            <Route path="support" element={<CustomerSupportPage />} />
          </Route>

          {/* =========================================
              4. BACKWARD COMPATIBILITY REDIRECTS
              ========================================= */}
          <Route path="/dashboard" element={<Navigate to="/portal/dashboard" replace />} />
          <Route path="/dashboard/coordinator" element={<Navigate to="/company/dashboard" replace />} />

          {/* 404 Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
