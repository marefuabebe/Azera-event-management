import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import BrandMark from '../components/common/BrandMark';
import {
  LayoutGrid,
  CalendarCheck,
  Calendar,
  MessageSquare,
  FileSpreadsheet,
  FileText,
  Users,
  CheckSquare,
  Mail,
  Bell,
  User,
  LogOut,
  ChevronDown,
  Search,
  Headphones,
  Menu,
  X,
  CreditCard,
  Boxes,
  ShieldCheck,
  Settings,
  Receipt,
  AlertTriangle,
  RotateCcw,
  Building,
  TrendingUp,
  ShieldAlert,
  CheckCheck,
  ChevronRight,
  Clock
} from 'lucide-react';

export default function CompanyLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const notificationsDropdownRef = useRef(null);
  const userDropdownRef = useRef(null);

  const handleLogout = async () => {
    await logout();
    navigate('/company/login');
  };

  // Absolute security guard: Customer accounts can never view Company Portal layout
  if (user && user.role === 'CUSTOMER') {
    return <Navigate to="/portal/dashboard" replace />;
  }

  const role = user?.role || 'COORDINATOR';

  // Helper to format relative time
  const formatTimeAgo = (dateString) => {
    if (!dateString) return 'Just now';
    const now = new Date();
    const date = new Date(dateString);
    const diffMinutes = Math.floor((now - date) / (1000 * 60));
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  // Real-time synchronization for notifications & financial badges
  const fetchLiveCounts = async () => {
    try {
      // 1. Fetch unread notifications
      const notifRes = await api.getNotifications();
      if (notifRes?.data) {
        const count = notifRes.data.counts?.unread ?? 0;
        setUnreadCount(count);
        if (Array.isArray(notifRes.data.notifications)) {
          setNotifications(notifRes.data.notifications.slice(0, 5));
        }
      }
    } catch (e) {
      console.debug('Failed to fetch live notifications:', e?.message);
    }

    // 2. Fetch live pending payments count for Finance Officers & Directors
    if (role === 'FINANCE' || role === 'ADMIN_DIRECTOR') {
      try {
        const payRes = await api.getAllPayments('?limit=1');
        if (payRes?.data?.summary) {
          setPendingPaymentsCount(payRes.data.summary.pendingCount || 0);
        }
      } catch (e) {
        console.debug('Failed to fetch payments count:', e?.message);
      }
    }

    // 3. Fetch live pending approvals count for Executive Administration
    if (role === 'ADMIN_DIRECTOR') {
      try {
        const appRes = await api.getApprovals('?status=PENDING&limit=1');
        if (appRes?.data?.counts?.pending !== undefined) {
          setPendingApprovalsCount(appRes.data.counts.pending);
        }
      } catch (e) {
        console.debug('Failed to fetch approvals count:', e?.message);
      }
    }
  };

  useEffect(() => {
    fetchLiveCounts();

    // True real-time polling every 15 seconds
    const interval = setInterval(fetchLiveCounts, 15000);

    // Refresh immediately when tab gains focus
    const handleFocus = () => fetchLiveCounts();
    window.addEventListener('focus', handleFocus);

    // Listen to in-app custom notification update events
    const handleCustomUpdate = () => fetchLiveCounts();
    window.addEventListener('eventora:notifications-updated', handleCustomUpdate);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('eventora:notifications-updated', handleCustomUpdate);
    };
  }, [role]);

  // Click-outside listener for dropdowns
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notificationsDropdownRef.current && !notificationsDropdownRef.current.contains(e.target)) {
        setNotificationsOpen(false);
      }
      if (userDropdownRef.current && !userDropdownRef.current.contains(e.target)) {
        setUserDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Mark all notifications as read
  const handleMarkAllAsRead = async () => {
    try {
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await api.markAllNotificationsRead();
      window.dispatchEvent(new CustomEvent('eventora:notifications-updated'));
    } catch (e) {
      console.debug('Failed to mark all notifications as read:', e);
    }
  };

  // Click a notification item: mark as read and navigate
  const handleNotificationClick = async (item) => {
    try {
      if (!item.isRead) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
        setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
        if (!item.id?.startsWith('notif-')) {
          await api.markNotificationRead(item.id);
        }
        window.dispatchEvent(new CustomEvent('eventora:notifications-updated'));
      }
    } catch (e) {
      console.debug('Failed to mark notification as read:', e);
    }
    setNotificationsOpen(false);
    if (item.link) {
      navigate(item.link);
    } else {
      navigate('/company/notifications');
    }
  };

  // Keyboard shortcut Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setUserDropdownOpen(false);
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Role labels
  const roleDisplayNames = {
    COORDINATOR: 'Event Coordinator',
    ADMIN_DIRECTOR: 'Executive Administration',
    FINANCE: 'Finance Officer',
    STAFF: 'Operations Staff'
  };

  const coordinatorAvatarUrl = user?.profile?.avatarUrl ||
    'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=200&q=80';

  // Coordinator Navigation with Structured Sections
  const coordinatorNavSections = [
    {
      title: 'Planning & Bookings',
      items: [
        { name: 'Dashboard', path: '/company/dashboard', icon: <LayoutGrid className="w-4 h-4" /> },
        { name: 'Booking Requests', path: '/company/bookings', icon: <CalendarCheck className="w-4 h-4" /> },
        { name: 'Consultations', path: '/company/consultations', icon: <MessageSquare className="w-4 h-4" /> },
        { name: 'Quotations', path: '/company/quotations', icon: <FileSpreadsheet className="w-4 h-4" /> },
        { name: 'Contracts', path: '/company/contracts', icon: <FileText className="w-4 h-4" /> }
      ]
    },
    {
      title: 'Operations & Providers',
      items: [
        { name: 'Events & Schedule', path: '/company/events', icon: <Calendar className="w-4 h-4" /> },
        { name: 'External Providers', path: '/company/partners', icon: <Users className="w-4 h-4" /> },
        { name: 'Tasks & Milestones', path: '/company/tasks', icon: <CheckSquare className="w-4 h-4" /> }
      ]
    },
    {
      title: 'Communication',
      items: [
        { name: 'Messages', path: '/company/messages', icon: <Mail className="w-4 h-4" /> },
        {
          name: 'Notifications',
          path: '/company/notifications',
          icon: <Bell className="w-4 h-4" />,
          badge: unreadCount > 0 ? unreadCount : null
        }
      ]
    },
    {
      title: 'Account',
      items: [
        { name: 'My Profile', path: '/company/profile', icon: <User className="w-4 h-4" /> }
      ]
    }
  ];

  // Dedicated Finance Officer Navigation with Structured Sections & Comfortable Spacing
  const financeNavSections = [
    {
      title: 'Finance & Billing',
      items: [
        { name: 'Dashboard', path: '/company/finance?tab=overview', icon: <LayoutGrid className="w-4 h-4" /> },
        {
          name: 'Payments',
          path: '/company/finance/payments',
          icon: <CreditCard className="w-4 h-4" />,
          badge: pendingPaymentsCount > 0 ? pendingPaymentsCount : null
        },
        { name: 'Transactions & Receipts', path: '/company/finance/transactions', icon: <Receipt className="w-4 h-4" /> },
        { name: 'Outstanding Balances', path: '/company/finance/balances', icon: <AlertTriangle className="w-4 h-4" /> },
        { name: 'Refunds & Adjustments', path: '/company/finance/refunds', icon: <RotateCcw className="w-4 h-4" /> },
        { name: 'Financial Reports', path: '/company/finance?tab=reports', icon: <TrendingUp className="w-4 h-4" /> }
      ]
    },
    {
      title: 'Communication',
      items: [
        { name: 'Messages', path: '/company/messages', icon: <Mail className="w-4 h-4" /> },
        {
          name: 'Notifications',
          path: '/company/notifications',
          icon: <Bell className="w-4 h-4" />,
          badge: unreadCount > 0 ? unreadCount : null
        }
      ]
    },
    {
      title: 'Account',
      items: [
        { name: 'Profile', path: '/company/profile', icon: <User className="w-4 h-4" /> }
      ]
    }
  ];

  // Dedicated Staff Navigation with Structured Sections
  const staffNavSections = [
    {
      title: 'Operations',
      items: [
        { name: 'Dashboard', path: '/company/dashboard', icon: <LayoutGrid className="w-4 h-4" /> },
        { name: 'My Tasks', path: '/company/tasks', icon: <CheckSquare className="w-4 h-4" /> },
        { name: 'My Events', path: '/company/events', icon: <Calendar className="w-4 h-4" /> },
        { name: 'Schedule', path: '/company/schedule', icon: <Clock className="w-4 h-4" /> }
      ]
    },
    {
      title: 'Communication',
      items: [
        { name: 'Messages', path: '/company/messages', icon: <Mail className="w-4 h-4" />, badge: 2 },
        {
          name: 'Notifications',
          path: '/company/notifications',
          icon: <Bell className="w-4 h-4" />,
          badge: unreadCount > 0 ? unreadCount : null
        }
      ]
    },
    {
      title: 'Account',
      items: [
        { name: 'Profile', path: '/company/profile', icon: <User className="w-4 h-4" /> }
      ]
    }
  ];

  // Dedicated Executive Administration Navigation with Structured Sections
  const directorNavSections = [
    {
      title: 'Executive Oversight',
      items: [
        { name: 'Dashboard', path: '/company/admin/dashboard', icon: <LayoutGrid className="w-4 h-4" /> },
        {
          name: 'Approval Requests',
          path: '/company/admin/approvals',
          icon: <CheckCheck className="w-4 h-4" />,
          badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : null
        },
        { name: 'Booking Oversight', path: '/company/admin/bookings', icon: <CalendarCheck className="w-4 h-4" /> },
        { name: 'Event Oversight', path: '/company/admin/events', icon: <Calendar className="w-4 h-4" /> },
        { name: 'Financial Overview', path: '/company/admin/finance', icon: <CreditCard className="w-4 h-4" /> }
      ]
    },
    {
      title: 'Operations & Intelligence',
      items: [
        { name: 'Employee Management', path: '/company/admin/employees', icon: <Users className="w-4 h-4" /> },
        { name: 'Provider Directory', path: '/company/admin/partners', icon: <Building className="w-4 h-4" /> },
        { name: 'Audit Logs', path: '/company/admin/audit-logs', icon: <ShieldCheck className="w-4 h-4" /> }
      ]
    },
    {
      title: 'System & Account',
      items: [
        {
          name: 'Notifications',
          path: '/company/admin/notifications',
          icon: <Bell className="w-4 h-4" />,
          badge: unreadCount > 0 ? unreadCount : null
        },
        { name: 'Company Settings', path: '/company/admin/settings', icon: <Settings className="w-4 h-4" /> },
        { name: 'My Profile', path: '/company/profile', icon: <User className="w-4 h-4" /> }
      ]
    }
  ];

  // Selected Nav Sections based on verified role
  const activeNavSections =
    role === 'STAFF'
      ? staffNavSections
      : role === 'FINANCE'
      ? financeNavSections
      : role === 'ADMIN_DIRECTOR'
      ? directorNavSections
      : coordinatorNavSections;

  const isLinkActive = (itemPath) => {
    const currentFull = location.pathname + location.search;
    if (currentFull === itemPath || location.pathname === itemPath) return true;
    if (role === 'ADMIN_DIRECTOR') {
      if (itemPath === '/company/admin/dashboard' && (
        location.pathname === '/company/admin/dashboard' || location.pathname === '/company/dashboard' || location.pathname === '/company/admin'
      )) return true;
      if (itemPath === '/company/admin/notifications' && (
        location.pathname === '/company/admin/notifications' || location.pathname === '/company/notifications'
      )) return true;
    }
    if (itemPath === '/company/finance/payments' && (
      location.pathname === '/company/finance/payments' ||
      (location.pathname === '/company/finance' && location.search === '?tab=pending')
    )) return true;
    if (itemPath === '/company/finance/transactions' && (
      location.pathname === '/company/finance/transactions' ||
      (location.pathname === '/company/finance' && location.search === '?tab=verified')
    )) return true;
    if (itemPath === '/company/finance/balances' && (
      location.pathname === '/company/finance/balances' ||
      (location.pathname === '/company/finance' && (location.search === '?tab=outstanding' || location.search === '?tab=balances'))
    )) return true;
    if (itemPath === '/company/finance/refunds' && (
      location.pathname === '/company/finance/refunds' ||
      (location.pathname === '/company/finance' && location.search === '?tab=refunds')
    )) return true;
    if (itemPath === '/company/finance?tab=reports' && (
      location.pathname === '/company/finance/reports' ||
      (location.pathname === '/company/finance' && location.search === '?tab=reports')
    )) return true;
    if (role === 'FINANCE' && itemPath === '/company/finance?tab=overview' && (
      location.pathname === '/company/dashboard' ||
      (location.pathname === '/company/finance' && (!location.search || location.search === '' || location.search === '?tab=overview'))
    )) return true;
    return false;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col font-sans antialiased text-slate-800">
      {/* Top Header matching Customer Dashboard & Screenshot */}
      <header className="h-16 bg-white border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 shadow-2xs">
        {/* Left: Mobile hamburger & Logo display */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden p-2 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Toggle Navigation"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          {/* Azera Brand Logo */}
          <Link to="/company/dashboard" className="flex items-center gap-2.5">
            <BrandMark size={32} />
            <div className="hidden sm:block">
              <span className="font-serif text-lg font-normal tracking-wide text-[#211D1B] block leading-tight">Azera</span>
              <span className="text-[9px] uppercase tracking-[0.16em] text-[#756B65] font-semibold block">Enterprise Workspace</span>
            </div>
          </Link>
        </div>

        {/* Center: Search input */}
        <div className="flex-1 max-w-md mx-4 hidden md:block">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search bookings, customers, events..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-xl pl-9 pr-14 py-2 text-xs text-slate-700 placeholder-slate-400 focus:outline-hidden focus:border-[#F20047] focus:bg-white transition-all shadow-2xs"
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 bg-white border border-slate-200 px-1.5 py-0.5 rounded font-medium">
              Ctrl + K
            </span>
          </div>
        </div>

        {/* Right: Notifications & Profile Pill */}
        <div className="flex items-center gap-3">
          {/* Notification Bell with Real-time Count & Popover */}
          <div className="relative" ref={notificationsDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen(!notificationsOpen);
                setUserDropdownOpen(false);
              }}
              className={`relative flex items-center justify-center w-10 h-10 rounded-xl transition-all cursor-pointer ${
                notificationsOpen
                  ? 'bg-rose-50 text-[#F20047] border border-rose-200 shadow-xs ring-2 ring-rose-100'
                  : 'bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 border border-slate-200/90 shadow-2xs hover:border-slate-300'
              }`}
              title="Notifications"
              aria-label="View notifications"
            >
              <Bell className="w-[18px] h-[18px] text-current transition-transform active:scale-95" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-[20px] items-center justify-center">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-60" />
                  <span className="relative min-w-[20px] h-5 px-1.5 rounded-full bg-[#F20047] text-white text-[10px] font-black flex items-center justify-center ring-2 ring-white shadow-xs leading-none">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                </span>
              )}
            </button>

            {/* Notification Dropdown Popover */}
            {notificationsOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
                {/* Header */}
                <div className="p-3.5 px-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-900 uppercase tracking-wider">Notifications</span>
                    {unreadCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#FFF0F4] text-[#F20047] border border-rose-200">
                        {unreadCount} unread
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500">
                        Up to date
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllAsRead}
                      className="text-[11px] font-bold text-slate-500 hover:text-[#F20047] flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Mark all read</span>
                    </button>
                  )}
                </div>

                {/* Notifications List */}
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 [scrollbar-width:thin]">
                  {notifications.length === 0 ? (
                    <div className="p-8 text-center">
                      <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2">
                        <Bell className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-bold text-slate-700">No notifications</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">You're all caught up with your updates.</p>
                    </div>
                  ) : (
                    notifications.map((notif) => (
                      <button
                        key={notif.id}
                        type="button"
                        onClick={() => handleNotificationClick(notif)}
                        className={`w-full text-left p-3.5 px-4 transition-colors flex items-start gap-3 cursor-pointer ${
                          !notif.isRead ? 'bg-rose-50/30 hover:bg-rose-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">
                          {notif.type === 'PAYMENT' || notif.type === 'REFUND_PROCESSED' || notif.type === 'FINANCIAL_ADJUSTMENT' ? (
                            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                              <CreditCard className="w-4 h-4" />
                            </div>
                          ) : notif.type === 'CONTRACT' ? (
                            <div className="w-8 h-8 rounded-lg bg-rose-50 text-[#F20047] flex items-center justify-center">
                              <FileText className="w-4 h-4" />
                            </div>
                          ) : notif.type === 'EVENT' || notif.type === 'CONSULTATION' ? (
                            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                              <Calendar className="w-4 h-4" />
                            </div>
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
                              <Bell className="w-4 h-4" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className={`text-xs truncate ${!notif.isRead ? 'font-black text-slate-900' : 'font-medium text-slate-700'}`}>
                              {notif.title}
                            </p>
                            {!notif.isRead && (
                              <span className="w-2 h-2 rounded-full bg-[#F20047] shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 leading-snug">
                            {notif.message}
                          </p>
                          <span className="text-[10px] text-slate-400 mt-1 block">
                            {formatTimeAgo(notif.createdAt)}
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {/* Footer Link */}
                <div className="p-2.5 px-4 bg-slate-50 border-t border-slate-100 text-center">
                  <Link
                    to="/company/notifications"
                    onClick={() => setNotificationsOpen(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F20047] hover:text-rose-700 transition-colors"
                  >
                    <span>View all notifications</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Profile Dropdown */}
          <div className="relative" ref={userDropdownRef}>
            <button
              onClick={() => {
                setUserDropdownOpen(!userDropdownOpen);
                setNotificationsOpen(false);
              }}
              className="flex items-center gap-2.5 p-1 sm:px-2 sm:py-1 rounded-xl hover:bg-slate-100 transition-colors text-left cursor-pointer"
            >
              <img
                src={coordinatorAvatarUrl}
                alt={user?.fullName || 'Coordinator'}
                className="w-8 h-8 rounded-full object-cover border border-slate-200"
              />
              <div className="hidden lg:block">
                <span className="text-xs font-bold text-slate-900 block leading-tight">
                  {user?.fullName || 'Mekdes Tadesse'}
                </span>
                <span className="text-[10px] text-slate-400 block font-medium">
                  {roleDisplayNames[role] || 'Event Coordinator'}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
            </button>

            {/* Dropdown Menu */}
            {userDropdownOpen && (
              <div className="absolute right-0 mt-2 w-48 bg-white rounded-2xl border border-slate-200 shadow-xl p-1.5 z-50 animate-in fade-in duration-150">
                <div className="px-3 py-2 border-b border-slate-100 mb-1">
                  <p className="text-xs font-bold text-slate-900 truncate">{user?.fullName}</p>
                  <p className="text-[10px] text-slate-400 truncate">{user?.email}</p>
                </div>
                <Link
                  to="/company/profile"
                  onClick={() => setUserDropdownOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  {role === 'FINANCE'
                    ? 'Finance Profile'
                    : role === 'STAFF'
                    ? 'Staff Profile'
                    : role === 'ADMIN_DIRECTOR'
                    ? 'Executive Profile'
                    : 'Coordinator Profile'}
                </Link>
                <Link
                  to="/company/support"
                  onClick={() => setUserDropdownOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  <Headphones className="w-3.5 h-3.5 text-slate-400" />
                  Support & Helpdesk
                </Link>
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#F20047] hover:bg-rose-50 rounded-xl transition-colors text-left cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Body with Sidebar + Content */}
      <div className="flex-1 flex min-w-0">
        {/* Left Sidebar matching exact screenshot design */}
        <aside
          className={`${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          } lg:translate-x-0 fixed lg:sticky lg:top-16 lg:self-start h-[calc(100vh-4rem)] max-h-[calc(100vh-4rem)] inset-y-0 lg:inset-y-auto left-0 w-64 bg-white border-r border-slate-200/80 z-30 transition-transform duration-200 flex flex-col p-3.5 shadow-sm lg:shadow-none shrink-0 select-none overflow-hidden`}
        >
          {/* Top Section: Identity + Primary Navigation with Natural Flow */}
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto pr-1 pb-3 [scrollbar-width:thin] scrollbar-color:rgba(203,213,225,0.6)_transparent">
            {/* Top Identity Card */}
            <div className="p-2.5 bg-slate-50/80 rounded-2xl border border-slate-200/70 flex items-center justify-between mb-3.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={coordinatorAvatarUrl}
                  alt={user?.fullName || 'Coordinator'}
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {user?.fullName || 'Sara Haile'}
                  </p>
                  <p className="text-[10px] text-slate-400 font-medium truncate">
                    {roleDisplayNames[role] || 'Event Coordinator'}
                  </p>
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>

            {/* Navigation Menu with Comfortable Element Spacing & Elegant SaaS Hierarchy */}
            <nav className="space-y-4">
              {activeNavSections.map((section) => (
                <div key={section.title} className="space-y-1">
                  <p className="px-3.5 pb-1 text-[10px] font-black text-slate-400 uppercase tracking-wider">
                    {section.title}
                  </p>
                  <div className="space-y-1">
                    {section.items.map((item) => {
                      const isActive = isLinkActive(item.path);
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                            isActive
                              ? 'bg-[#FFF0F4] text-[#F20047] font-bold border border-rose-100/80 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={isActive ? 'text-[#F20047]' : 'text-slate-400'}>
                              {item.icon}
                            </span>
                            <span className="truncate">{item.name}</span>
                          </div>

                          {item.badge !== undefined && item.badge !== null && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F20047] text-white">
                              {item.badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            {/* Utilities & Session (Natural Flow with Zero Empty Void) */}
            <div className="pt-3.5 mt-4 border-t border-slate-100 space-y-1 shrink-0">
              <Link
                to="/company/support"
                className="flex items-center gap-3 px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-50 rounded-xl transition-colors"
              >
                <Headphones className="w-4 h-4 text-slate-400" />
                <span>Help & Support</span>
              </Link>

              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-[#F20047] hover:bg-rose-50/50 rounded-xl transition-colors cursor-pointer text-left"
              >
                <LogOut className="w-4 h-4 text-slate-400" />
                <span>Logout</span>
              </button>
            </div>

            {/* Subtle Operational Status Pill */}
            <div className="mt-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-[10px] text-slate-500 flex items-center justify-between shrink-0">
              <span className="flex items-center gap-1.5 font-medium text-slate-600">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>Operational</span>
              </span>
              <span className="font-mono text-slate-400 text-[9px]">Addis Ababa (UTC+3)</span>
            </div>
          </div>
        </aside>

        {/* Mobile backdrop overlay */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-900/20 backdrop-blur-xs z-30 lg:hidden"
          />
        )}

        {/* Main Content Workspace */}
        <main className="flex-1 p-2 sm:p-3 lg:p-4 overflow-y-auto max-w-7xl mx-auto w-full">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
