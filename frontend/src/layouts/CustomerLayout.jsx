import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import BookingModal from '../components/booking/BookingModal';
import EmailVerificationBanner from '../components/auth/EmailVerificationBanner';
import BrandMark from '../components/common/BrandMark';
import {
  LayoutGrid,
  Calendar,
  MessageSquare,
  FileSpreadsheet,
  FileText,
  CreditCard,
  Mail,
  Bell,
  Star,
  User,
  LogOut,
  ChevronDown,
  HelpCircle,
  Search,
  X,
  ChevronRight,
  Plus,
  CornerDownLeft,
  Headphones
} from 'lucide-react';

export default function CustomerLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const searchInputRef = useRef(null);

  // Real-time unread notifications sync
  const fetchUnreadCount = async () => {
    try {
      const res = await api.getNotifications();
      if (res?.data?.counts) {
        setUnreadCount(res.data.counts.unread || 0);
      }
    } catch (e) {
      // quiet
    }
  };

  useEffect(() => {
    fetchUnreadCount();
    const interval = setInterval(fetchUnreadCount, 15000);
    const handleFocus = () => fetchUnreadCount();
    window.addEventListener('focus', handleFocus);
    const handleUpdate = () => fetchUnreadCount();
    window.addEventListener('eventora:notifications-updated', handleUpdate);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('eventora:notifications-updated', handleUpdate);
    };
  }, []);

  // Global Keyboard Shortcut: Cmd+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else {
      setSearchQuery('');
    }
  }, [searchOpen]);

  const commandItems = [
    {
      category: 'Pages & Navigation',
      items: [
        { title: 'My Bookings', desc: 'Track event reservations and coordinators', path: '/portal/bookings', icon: <Calendar className="w-4 h-4 text-rose-500" /> },
        { title: 'Dashboard', desc: 'Overview of events, timeline, and financials', path: '/portal/dashboard', icon: <LayoutGrid className="w-4 h-4 text-blue-500" /> },
        { title: 'Consultations', desc: 'Booked consultations & advisory sessions', path: '/portal/consultations', icon: <MessageSquare className="w-4 h-4 text-emerald-500" /> },
        { title: 'Quotations', desc: 'Proposals, budget estimates, and pricing', path: '/portal/quotations', icon: <FileSpreadsheet className="w-4 h-4 text-amber-500" /> },
        { title: 'Contracts', desc: 'Legally binding agreements and signed NDAs', path: '/portal/contracts', icon: <FileText className="w-4 h-4 text-indigo-500" /> },
        { title: 'Payments', desc: 'Deposit slips, Telebirr & CBE transfer receipts', path: '/portal/payments', icon: <CreditCard className="w-4 h-4 text-purple-500" /> }
      ]
    },
    {
      category: 'Active Celebrations',
      items: [
        { title: "Little Noah's 1st Birthday Party", desc: 'EVT-2026-0002 · Nov 10, 2026 · Bole Medhanialem', path: '/portal/bookings', icon: <Calendar className="w-4 h-4 text-rose-500" /> },
        { title: 'Almaz & Dawit Royal Wedding Celebration', desc: 'EVT-2026-0001 · Dec 5, 2026 · Skylight Hotel Grand Ballroom', path: '/portal/bookings', icon: <Calendar className="w-4 h-4 text-amber-500" /> }
      ]
    },
    {
      category: 'Quick Customer Actions',
      items: [
        {
          title: 'Request New Event Reservation',
          desc: 'Submit specifications for a wedding, birthday, or gala',
          action: () => {
            setSearchOpen(false);
            setBookingModalOpen(true);
          },
          icon: <Plus className="w-4 h-4 text-[#B95650]" />
        },
        {
          title: 'Contact Azera Customer Support',
          desc: 'Reach your dedicated event concierge',
          path: '/portal/support',
          icon: <HelpCircle className="w-4 h-4 text-slate-500" />
        }
      ]
    }
  ];

  const filteredCommands = commandItems.map((group) => ({
    category: group.category,
    items: group.items.filter((item) =>
      item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.desc.toLowerCase().includes(searchQuery.toLowerCase())
    )
  })).filter((group) => group.items.length > 0);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navLinks = [
    {
      name: 'Dashboard',
      path: '/portal/dashboard',
      icon: <LayoutGrid className="w-4 h-4" />
    },
    {
      name: 'My Bookings',
      path: '/portal/bookings',
      icon: <Calendar className="w-4 h-4" />
    },
    {
      name: 'Consultations',
      path: '/portal/consultations',
      icon: <MessageSquare className="w-4 h-4" />
    },
    {
      name: 'Quotations',
      path: '/portal/quotations',
      icon: <FileSpreadsheet className="w-4 h-4" />
    },
    {
      name: 'Contracts',
      path: '/portal/contracts',
      icon: <FileText className="w-4 h-4" />
    },
    {
      name: 'Payments',
      path: '/portal/payments',
      icon: <CreditCard className="w-4 h-4" />
    },
    {
      name: 'Messages',
      path: '/portal/messages',
      icon: <Mail className="w-4 h-4" />,
      badge: 2
    },
    {
      name: 'Notifications',
      path: '/portal/notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: unreadCount > 0 ? unreadCount : null
    },
    {
      name: 'Reviews',
      path: '/portal/reviews',
      icon: <Star className="w-4 h-4" />
    },
    {
      name: 'Profile',
      path: '/portal/profile',
      icon: <User className="w-4 h-4" />
    }
  ];

  const displayName = user?.fullName || 'Sarah Ahmed';
  const displayRole = user?.role === 'CUSTOMER' ? 'Customer' : (user?.role || 'Customer');
  const userAvatar = user?.profile?.avatarUrl || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80";

  return (
    <div className="min-h-screen bg-[#F7F2EC] flex flex-col md:flex-row font-sans text-[#211D1B]">
      {/* Mobile Top Bar */}
      <div className="md:hidden bg-[#FFFDFC] border-b border-[#E8DDD3] px-4 py-3 flex items-center justify-between sticky top-0 z-40">
        <Link to="/" className="flex items-center gap-2.5">
          <BrandMark size={32} />
          <span className="font-serif text-xl font-normal text-[#211D1B]">
            Azera
          </span>
        </Link>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 rounded-lg text-[#756B65] hover:bg-[#F7F2EC]"
          aria-label="Toggle Navigation"
        >
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            {mobileMenuOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
      </div>

      {/* Desktop Sidebar (Sticky to viewport, scrollbar hidden for clean border) */}
      <aside
        className={`${mobileMenuOpen ? 'block' : 'hidden'
          } md:flex flex-col w-full md:w-60 bg-[#FFFDFC] border-r border-[#E8DDD3] flex-shrink-0 md:sticky md:top-0 md:h-screen md:overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden z-30 justify-between py-5 px-4`}
      >
        <div>
          {/* Logo Header matching design */}
          <Link to="/" className="flex items-center gap-2.5 px-3 mb-5">
            <BrandMark size={34} />
            <div>
              <span className="font-serif text-lg font-normal tracking-wide text-[#211D1B] block leading-tight">
                Azera
              </span>
              <span className="text-[9px] uppercase tracking-[0.16em] text-[#756B65] font-semibold block">
                Events &amp; Celebrations
              </span>
            </div>
          </Link>

          {/* User Profile in Sidebar */}
          <Link
            to="/portal/profile"
            className="flex items-center gap-3 px-3 py-2.5 mb-5 rounded-2xl bg-[#F7F2EC] hover:bg-[#FCECE8]/50 border border-[#E8DDD3] hover:border-[#E8B5A6] transition-all text-left group"
          >
            <div className="w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0 border-2 border-white shadow-2xs group-hover:border-[#E8B5A6] transition-colors">
              <img
                src={userAvatar}
                alt={displayName}
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.target.style.display = 'none';
                  e.target.nextSibling.style.display = 'flex';
                }}
              />
              <div className="w-full h-full hidden items-center justify-center bg-[#FCECE8] text-[#B95650] font-bold text-xs">
                {displayName.charAt(0)}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#211D1B] group-hover:text-[#B95650] truncate transition-colors leading-tight">
                {displayName}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span className="text-[10px] text-[#756B65] font-medium truncate leading-tight">
                  {displayRole}
                </span>
              </div>
            </div>
          </Link>

          {/* Navigation Links List */}
          <nav className="space-y-1.5">
            {navLinks.map((link, idx) => {
              const isActive = location.pathname === link.path || (link.path === '/portal/dashboard' && location.pathname === '/portal');
              const isSectionBreak = idx === 3 || idx === 6;

              return (
                <React.Fragment key={link.path}>
                  {isSectionBreak && (
                    <div className="pt-2.5 pb-1.5">
                      <div className="h-px bg-[#E8DDD3]/80 mx-2"></div>
                    </div>
                  )}
                  <Link
                    to={link.path}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`group flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all border ${
                      isActive
                        ? 'bg-[#FCECE8] text-[#B95650] font-bold border-[#E8B5A6] shadow-2xs'
                        : 'border-transparent text-[#756B65] hover:text-[#B95650] hover:bg-[#FCECE8]/50 hover:border-[#E8B5A6]/40'
                    }`}
                  >
                    <span className={`transition-colors ${isActive ? 'text-[#B95650]' : 'text-[#756B65] group-hover:text-[#B95650]'}`}>
                      {link.icon}
                    </span>
                    <span className="truncate transition-colors">{link.name}</span>
                    {link.badge && (
                      <span className="ml-auto w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center bg-[#B95650] text-white">
                        {link.badge}
                      </span>
                    )}
                  </Link>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Professional Help Element & Logout Footer */}
        <div className="mt-auto pt-4 space-y-3">
          {/* Help & Support Element */}
          <div className="p-3.5 rounded-2xl bg-[#FCECE8]/60 border border-[#E8B5A6]/60 text-left">
            <div className="flex items-center gap-2.5 mb-2.5">
              <div className="w-7 h-7 rounded-lg bg-[#FCECE8] text-[#B95650] flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4 text-[#B95650]" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#211D1B] leading-tight">Need Help?</h4>
                <p className="text-[10px] text-[#756B65] font-medium">Contact our support team</p>
              </div>
            </div>
            <Link
              to="/portal/support"
              className="block w-full py-2 px-3 text-center rounded-xl bg-[#FFFDFC] border border-[#E8B5A6] hover:bg-[#B95650] hover:text-white text-[#B95650] text-xs font-bold shadow-2xs transition-all"
            >
              Get Support
            </Link>
          </div>

          {/* Sidebar Footer Logout */}
          <div className="pt-2 border-t border-[#E8DDD3]">
            <button
              onClick={handleLogout}
              className="group w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#756B65] hover:text-[#B95650] hover:bg-[#FCECE8]/50 border border-transparent hover:border-[#E8B5A6]/40 transition-all cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-[#756B65] group-hover:text-[#B95650] transition-colors" />
              <span className="transition-colors">Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar with Global Search and User Profile */}
        <header className="bg-transparent px-6 md:px-10 py-3.5 flex items-center justify-between gap-4">
          {/* Top Bar Left: Global Command Search Bar */}
          <div className="relative flex-1 max-w-sm md:max-w-md lg:max-w-lg">
            <button
              onClick={() => setSearchOpen(true)}
              className="w-full flex items-center justify-between px-3.5 py-2 bg-[#FFFDFC] hover:bg-white border border-[#E8DDD3] rounded-2xl shadow-2xs hover:border-[#B95650]/40 transition-all text-left group cursor-pointer"
            >
              <div className="flex items-center gap-2.5 text-[#756B65] group-hover:text-[#211D1B] transition-colors">
                <Search className="w-4 h-4 text-[#756B65] shrink-0" />
                <span className="text-xs font-medium text-[#756B65] group-hover:text-[#211D1B] transition-colors truncate">
                  Search bookings, quotations, contracts...
                </span>
              </div>
              <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F7F2EC] border border-[#E8DDD3] text-[10px] font-bold text-[#756B65] font-mono shadow-2xs">
                <span>Ctrl</span>
                <span>+</span>
                <span>K</span>
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-4 sm:gap-5">
            {/* Notification Bell with Dynamic Real-time Count */}
            <Link
              to="/portal/notifications"
              className="relative p-2 rounded-xl border border-[#E8DDD3] bg-[#FFFDFC] hover:bg-white text-[#756B65] hover:text-[#B95650] transition-colors shadow-2xs flex items-center justify-center w-10 h-10"
              title="Notifications"
            >
              <Bell className="w-5 h-5 text-[#756B65] transition-transform active:scale-95" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 rounded-full bg-[#B95650] text-white text-[10px] font-black flex items-center justify-center ring-2 ring-[#FFFDFC] shadow-xs leading-none">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            {/* User Profile Pill Card */}
            <div className="relative">
              <button
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className="flex items-center gap-3 bg-[#FFFDFC] px-3.5 py-1.5 rounded-2xl border border-[#E8DDD3] shadow-xs hover:border-[#B95650]/40 transition-all text-left cursor-pointer"
              >
                <div className="w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0 border border-[#E8DDD3]">
                  <img
                    src={userAvatar}
                    alt={displayName}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.target.style.display = 'none';
                      e.target.nextSibling.style.display = 'flex';
                    }}
                  />
                  <div className="w-full h-full hidden items-center justify-center bg-[#FCECE8] text-[#B95650] font-bold text-xs">
                    {displayName.charAt(0)}
                  </div>
                </div>
                <div className="pr-1">
                  <div className="text-xs font-bold text-[#211D1B] leading-tight">{displayName}</div>
                  <div className="text-[10px] text-[#756B65] font-medium leading-tight">{displayRole}</div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-[#756B65] ml-1" />
              </button>

              {userDropdownOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-[#FFFDFC] rounded-xl shadow-lg border border-[#E8DDD3] py-1.5 z-50">
                  <Link
                    to="/portal/profile"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#756B65] hover:text-[#B95650] hover:bg-[#FCECE8]/40"
                  >
                    <User className="w-3.5 h-3.5 text-[#756B65]" />
                    <span>My Profile</span>
                  </Link>
                  <Link
                    to="/"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#756B65] hover:text-[#B95650] hover:bg-[#FCECE8]/40"
                  >
                    <span>Public Website</span>
                  </Link>
                  <button
                    onClick={() => {
                      setUserDropdownOpen(false);
                      handleLogout();
                    }}
                    className="w-full flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#B95650] hover:bg-[#FCECE8]/50 text-left border-t border-[#E8DDD3] mt-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Child Pages Content */}
        <main className="flex-1 px-6 md:px-10 pb-10 overflow-y-auto">
          <EmailVerificationBanner />
          <Outlet />
        </main>
      </div>

      {/* Global Command Palette Dialog Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-start justify-center pt-16 sm:pt-24 px-4 animate-in fade-in"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="bg-[#FFFDFC] rounded-3xl max-w-xl w-full shadow-2xl border border-[#E8DDD3] overflow-hidden flex flex-col text-[#211D1B] animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Input Bar */}
            <div className="relative flex items-center px-4 py-3.5 border-b border-[#E8DDD3]/80">
              <Search className="w-5 h-5 text-[#756B65] ml-1 mr-3 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type a booking, service, or destination..."
                className="w-full bg-transparent text-sm font-semibold text-[#211D1B] placeholder:text-[#756B65] focus:outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="p-1 rounded-lg text-[#756B65] hover:text-[#211D1B] hover:bg-[#F7F2EC] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Results List */}
            <div className="max-h-96 overflow-y-auto p-3 space-y-4 [scrollbar-width:none]">
              {filteredCommands.length === 0 ? (
                <div className="py-12 text-center text-[#756B65]">
                  <Search className="w-8 h-8 mx-auto mb-2 text-[#E8DDD3]" />
                  <p className="text-xs font-bold text-[#211D1B]">No matching results found</p>
                  <p className="text-[11px] text-[#756B65] mt-1">Try searching for &quot;wedding&quot;, &quot;quotation&quot;, or &quot;contracts&quot;</p>
                </div>
              ) : (
                filteredCommands.map((group) => (
                  <div key={group.category} className="space-y-1">
                    <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#756B65]">
                      {group.category}
                    </p>
                    <div className="space-y-0.5">
                      {group.items.map((item) => (
                        <button
                          key={item.title}
                          onClick={() => {
                            if (item.action) {
                              item.action();
                            } else if (item.path) {
                              setSearchOpen(false);
                              navigate(item.path);
                            }
                          }}
                          className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-[#FCECE8]/60 hover:text-[#211D1B] transition-all text-left group cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-[#F7F2EC] border border-[#E8DDD3] flex items-center justify-center shrink-0 group-hover:border-[#E8B5A6] group-hover:bg-[#FFFDFC] transition-colors">
                              {item.icon}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#211D1B] group-hover:text-[#B95650] transition-colors truncate">
                                {item.title}
                              </p>
                              <p className="text-[10px] text-[#756B65] truncate">
                                {item.desc}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-[#E8DDD3] group-hover:text-[#B95650] group-hover:translate-x-0.5 transition-all shrink-0 ml-2" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Modal Footer Key Hints */}
            <div className="px-4 py-2.5 bg-[#F7F2EC] border-t border-[#E8DDD3] flex items-center justify-between text-[11px] text-[#756B65] font-medium">
              <div className="flex items-center gap-2">
                <span>Quick jump</span>
                <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-bold inline-flex items-center gap-1">
                  <CornerDownLeft className="w-2.5 h-2.5 text-slate-500" />
                  <span>Select</span>
                </kbd>
              </div>
              <div className="flex items-center gap-2">
                <span>Close</span>
                <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-bold">ESC</kbd>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Global Booking Modal */}
      <BookingModal
        isOpen={bookingModalOpen}
        onClose={() => setBookingModalOpen(false)}
      />
    </div>
  );
}
