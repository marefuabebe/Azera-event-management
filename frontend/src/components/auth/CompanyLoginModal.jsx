import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { X, Mail, Lock, Eye, EyeOff, AlertCircle, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import BrandMark from '../common/BrandMark';

export default function CompanyLoginModal({ isOpen, onClose, onSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState({ message: '', code: null });
  const [loading, setLoading] = useState(false);
  const backdropRef = useRef(null);

  const { user, login, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Reset errors and fields on open/close & manage body scroll
  useEffect(() => {
    if (isOpen) {
      setError({ message: '', code: null });
      setLoading(false);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  // If already authenticated with employee role, redirect straight to company dashboard
  useEffect(() => {
    if (isOpen && user && user.role !== 'CUSTOMER') {
      if (onClose) onClose();
      navigate('/company/dashboard', { replace: true });
    }
  }, [isOpen, user, navigate, onClose]);

  // Close modal when pressing Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        if (onClose) onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError({ message: '', code: null });
    setLoading(true);

    try {
      // If currently signed in as customer, cleanly clear client session first
      if (user && user.role === 'CUSTOMER') {
        await logout();
      }

      const res = await login(email, password, 'COMPANY');

      // Reject customer accounts attempting to use internal company portal
      if (res.user.role === 'CUSTOMER') {
        await logout();
        setError({
          message: 'This account is registered as a customer. Please sign in through the Client Portal.',
          code: 'CUSTOMER_PORTAL_REQUIRED'
        });
        setLoading(false);
        return;
      }

      toast.success(`Welcome back, ${res.user.fullName || 'Staff Member'}!`, 'Employee Sign In Successful');
      if (onClose) onClose();

      if (onSuccess) {
        onSuccess(res.user);
        return;
      }

      navigate('/company/dashboard');
    } catch (err) {
      setError({
        message: err.message || 'Staff authentication failed. Please check your credentials.',
        code: err.code || (err.message?.includes('Client Portal') ? 'CUSTOMER_PORTAL_REQUIRED' : null)
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSignOutCustomer = async () => {
    await logout();
    setError({ message: '', code: null });
  };

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === backdropRef.current && onClose) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="company-login-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white rounded-[28px] max-w-md w-full p-6 sm:p-8 overflow-hidden shadow-2xl border border-slate-100 my-8 animate-scale-in"
      >
        {/* Prominent Close "X" Button */}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (onClose) onClose();
          }}
          className="absolute top-5 right-5 p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer z-30 pointer-events-auto"
          aria-label="Close modal"
          title="Close modal"
        >
          <X className="w-5 h-5 stroke-[2.2]" />
        </button>

        {/* Brand Header */}
        <div className="text-center pt-1 mb-4">
          <div className="flex items-center justify-center gap-2.5 mb-2.5">
            <BrandMark size="md" />
            <span className="font-serif text-2xl font-bold tracking-tight text-[#211D1B]">Azera</span>
          </div>

          <div className="mb-2">
            <span className="inline-block px-3 py-1 rounded-full text-[10.5px] font-bold text-[#B95650] bg-[#FCECE8] border border-[#E8B5A6]/50 tracking-wider uppercase">
              Internal Company Portal
            </span>
          </div>

          <h2 id="company-login-modal-title" className="text-2xl font-bold text-[#1E293B] tracking-tight">
            Employee Sign In
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Access coordinator tools, quotations, contracts, and company operations.
          </p>

          {/* Crimson accent underline pill */}
          <div className="w-10 h-1 bg-[#B95650] rounded-full mx-auto mt-2.5" />
        </div>

        {/* Client Session Active Warning Banner */}
        {user && user.role === 'CUSTOMER' && (
          <div className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Client active: <strong>{user.email}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={handleSignOutCustomer}
              className="text-[11px] font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer self-end sm:self-auto"
            >
              Sign Out First
            </button>
          </div>
        )}

        {/* Error message */}
        {error.message && (
          <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error.message}</span>
            </div>
            {error.code === 'CUSTOMER_PORTAL_REQUIRED' && (
              <div className="pt-2 border-t border-rose-200/80 flex justify-end">
                <Link
                  to="/login"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#B95650] hover:bg-[#a3443e] text-white text-[11px] font-bold transition shadow-2xs cursor-pointer"
                >
                  <span>Go to Client Portal</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#211D1B] uppercase tracking-wider mb-1.5">
              Company Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#756B65] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="coordinator@azera.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#F7F2EC]/60 border border-[#E8DDD3] text-[#211D1B] placeholder-[#756B65]/60 text-xs sm:text-sm font-medium focus:outline-none focus:border-[#B95650] focus:bg-[#FFFDFC] focus:ring-2 focus:ring-[#B95650]/15 transition-all"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-[#211D1B] uppercase tracking-wider">
                Password
              </label>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#756B65] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter company password"
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#F7F2EC]/60 border border-[#E8DDD3] text-[#211D1B] placeholder-[#756B65]/60 text-xs sm:text-sm font-medium focus:outline-none focus:border-[#B95650] focus:bg-[#FFFDFC] focus:ring-2 focus:ring-[#B95650]/15 transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#756B65] hover:text-[#211D1B] cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 py-3 px-4 bg-[#B95650] hover:bg-[#a84842] disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm hover:shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <span>Sign In to Company Portal</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </form>

        {/* Footer switcher to Client Portal */}
        <div className="mt-5 pt-4 border-t border-slate-100 text-center text-xs text-[#64748B]">
          Looking for customer celebration bookings?{' '}
          <Link
            to="/login"
            onClick={onClose}
            className="text-[#B95650] hover:underline font-semibold"
          >
            Client Portal →
          </Link>
        </div>
      </div>
    </div>
  );
}
