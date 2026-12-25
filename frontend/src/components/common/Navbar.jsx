import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { User, Menu, X, ChevronDown, LogOut, LayoutDashboard, ArrowRight, Globe, Home, Calendar, Package, ClipboardList, Image, Users, Mail } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import BrandMark from './BrandMark';

export default function Navbar({ onOpenBooking, onOpenLogin, onOpenRegister }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [langDropdownOpen, setLangDropdownOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const { user, logout } = useAuth();
  const location = useLocation();
  const avatarUrl = user?.profile?.avatarUrl;

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navLinks = [
    { label: 'Home', path: '/', icon: Home },
    { label: 'Services', path: '/services', icon: Calendar },
    { label: 'Packages', path: '/packages', icon: Package },
    { label: 'How It Works', path: '/how-it-works', icon: ClipboardList },
    { label: 'Our Events', path: '/gallery', icon: Image },
    { label: 'About Us', path: '/about', icon: Users },
    { label: 'Contact', path: '/contact', icon: Mail }
  ];

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const closeAllDropdowns = () => {
    setLangDropdownOpen(false);
    setUserDropdownOpen(false);
  };

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-200 ${
        scrolled
          ? 'border-b border-[#E8DDD3] bg-[#F7F2EC]/98 shadow-[0_8px_24px_rgba(33,29,27,0.06)] backdrop-blur-sm'
          : 'border-b border-transparent bg-transparent'
      }`}
    >
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="Azera home">
          <BrandMark />
          <div className="hidden flex-col leading-none sm:flex">
            <span className="font-serif text-[20px] font-normal tracking-[-0.02em] text-[#211D1B]">Azera</span>
            <span className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-[0.22em] text-[#756B65]">Events & Celebrations</span>
          </div>
        </Link>

        <nav className="hidden flex-1 items-center justify-center lg:flex" aria-label="Primary navigation">
          {navLinks.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.path}
                to={link.path}
                className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1.5 py-2 text-[13px] font-medium transition-colors xl:px-2 ${
                  isActive(link.path)
                    ? 'text-[#211D1B] font-semibold'
                    : 'text-[#756B65] hover:text-[#211D1B]'
                }`}
                onClick={closeAllDropdowns}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{link.label}</span>
                <span
                  className={`absolute -bottom-1 left-0 h-px w-full bg-[#C85F58] transition-opacity duration-200 ${
                    isActive(link.path) ? 'opacity-100' : 'opacity-0'
                  }`}
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </nav>

        <div className="hidden flex-shrink-0 items-center gap-4 sm:flex">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setLangDropdownOpen(!langDropdownOpen);
                setUserDropdownOpen(false);
              }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[#E8DDD3] bg-[#FFFDFC] px-2.5 text-[12px] font-medium text-[#211D1B] transition-colors hover:border-[#C85F58]/50"
              aria-expanded={langDropdownOpen}
              aria-haspopup="listbox"
            >
              <Globe className="w-3.5 h-3.5 text-[#756B65]" aria-hidden="true" />
              <span>EN</span>
              <ChevronDown className={`w-3 h-3 text-[#756B65] transition-transform ${langDropdownOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {langDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-36 bg-[#FFFDFC] border border-[#E8DDD3] shadow-[0_16px_32px_rgba(33,29,27,0.08)] rounded-md py-1 z-50 animate-fade-in">
                <button
                  type="button"
                  onClick={() => setLangDropdownOpen(false)}
                  className="w-full text-left px-3 py-2 text-sm font-medium text-[#C85F58] bg-[#FCECE8] cursor-pointer"
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLangDropdownOpen(false)}
                  className="w-full text-left px-3 py-2 text-sm font-medium text-[#756B65] hover:bg-[#F7F2EC] cursor-pointer"
                >
                  Amharic
                  <span className="ml-1 text-[10px] uppercase tracking-[0.12em] text-[#C85F58]">Soon</span>
                </button>
              </div>
            )}
          </div>

          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setUserDropdownOpen(!userDropdownOpen);
                  setLangDropdownOpen(false);
                }}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E8DDD3] bg-[#FFFDFC] transition-colors hover:border-[#C85F58] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C85F58]/40"
                aria-label="Open account menu"
                aria-expanded={userDropdownOpen}
                aria-haspopup="menu"
              >
                {avatarUrl && !avatarLoadFailed ? (
                  <img
                    src={avatarUrl}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={() => setAvatarLoadFailed(true)}
                  />
                ) : (
                  <User className="h-4 w-4 text-[#756B65]" aria-hidden="true" />
                )}
              </button>
              {userDropdownOpen && (
                <div className="absolute right-0 mt-1.5 w-52 bg-[#FFFDFC] border border-[#E8DDD3] shadow-[0_16px_32px_rgba(33,29,27,0.08)] rounded-md py-2 z-50 animate-fade-in">
                  <div className="px-4 py-2 border-b border-[#E8DDD3]">
                    <p className="text-[10px] uppercase tracking-[0.15em] text-[#756B65]">Signed in as</p>
                    <p className="mt-1 text-sm font-semibold text-[#211D1B] truncate">{user.fullName}</p>
                  </div>
                  <Link
                    to={user.role === 'CUSTOMER' ? '/portal/dashboard' : '/company/dashboard'}
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#211D1B] hover:bg-[#F7F2EC]"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5 text-[#756B65]" aria-hidden="true" />
                    {user.role === 'CUSTOMER' ? 'Customer portal' : 'Company dashboard'}
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setUserDropdownOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#C85F58] hover:bg-[#FCECE8] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  closeAllDropdowns();
                  if (onOpenLogin) onOpenLogin();
                  else window.dispatchEvent(new CustomEvent('azera:open-login'));
                }}
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-[12px] font-medium text-[#211D1B] transition-colors hover:bg-[#E8DDD3]/40 cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-[#756B65]" aria-hidden="true" />
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  closeAllDropdowns();
                  if (onOpenRegister) onOpenRegister();
                  else window.dispatchEvent(new CustomEvent('azera:open-register'));
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[#E8DDD3] bg-[#FFFDFC] px-3 text-[12px] font-medium text-[#C85F58] transition-colors hover:border-[#C85F58] hover:bg-[#FCECE8]/40 cursor-pointer"
              >
                Register
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenBooking}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#C85F58] px-4 py-2 text-[12px] font-semibold text-white shadow-[0_8px_18px_rgba(200,95,88,0.22)] transition-all duration-200 hover:bg-[#B8524B] hover:shadow-[0_12px_24px_rgba(200,95,88,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C85F58]/40 cursor-pointer"
          >
            Book an event
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex sm:hidden items-center gap-2">
          <button
            type="button"
            onClick={onOpenBooking}
            className="h-10 px-4 rounded-md bg-[#C85F58] text-white text-sm font-semibold shadow-[0_8px_18px_rgba(200,95,88,0.2)]"
          >
            Book
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[#211D1B] transition-colors hover:bg-[#E8DDD3]/40"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-[#E8DDD3] bg-[#F7F2EC] px-4 pt-4 pb-6 space-y-1 animate-slide-down">
          {navLinks.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.path}
                to={link.path}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2 block px-3 py-3 rounded-md text-sm ${
                  isActive(link.path) ? 'bg-[#FFFDFC] text-[#C85F58] font-semibold shadow-xs' : 'text-[#756B65] font-medium hover:bg-[#E8DDD3]/40'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {link.label}
              </Link>
            );
          })}
          <div className="pt-3 mt-2 border-t border-[#E8DDD3] space-y-2">
            {user ? (
              <>
                <Link
                  to={user.role === 'CUSTOMER' ? '/portal/dashboard' : '/company/dashboard'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block w-full text-center py-3 text-sm font-semibold text-[#211D1B] bg-[#FFFDFC] border border-[#E8DDD3] rounded-md"
                >
                  My portal
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    logout();
                  }}
                  className="block w-full text-center py-3 text-sm font-semibold text-[#C85F58] bg-[#FCECE8] rounded-md cursor-pointer"
                >
                  Sign out
                </button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    if (onOpenLogin) onOpenLogin();
                    else window.dispatchEvent(new CustomEvent('azera:open-login'));
                  }}
                  className="text-center py-3 text-sm font-semibold text-[#211D1B] border border-[#E8DDD3] bg-[#FFFDFC] rounded-md cursor-pointer"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    if (onOpenRegister) onOpenRegister();
                    else window.dispatchEvent(new CustomEvent('azera:open-register'));
                  }}
                  className="text-center py-3 text-sm font-semibold text-[#C85F58] border border-[#E8DDD3] bg-[#FCECE8] rounded-md cursor-pointer"
                >
                  Register
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenBooking();
              }}
              className="block w-full text-center py-3 text-sm font-semibold text-white bg-[#C85F58] rounded-md cursor-pointer shadow-sm"
            >
              Book an event
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in { animation: fadeIn 0.15s ease-out forwards; }
        .animate-slide-down { animation: slideDown 0.2s ease-out forwards; }
      `}</style>
    </header>
  );
}