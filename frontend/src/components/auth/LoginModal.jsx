import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { X, Mail, Lock, Eye, EyeOff, AlertCircle, Sparkles, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import BrandMark from '../common/BrandMark';
import { getPendingBooking, hasPendingBooking } from '../../utils/pendingBookingStorage';

export default function LoginModal({ isOpen, onClose, onSuccess, onSwitchToRegister }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState({ message: '', code: null });
  const [loading, setLoading] = useState(false);
  const backdropRef = useRef(null);

  const { login, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const hasDraft = hasPendingBooking();

  // Reset errors and fields on open/close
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

  // Close on Escape key press
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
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
      const res = await login(email, password, 'CUSTOMER');

      // Strictly verify customer role on client portal
      if (res.user.role !== 'CUSTOMER') {
        await logout();
        setError({
          message: 'This is a company employee account. Please sign in through the Employee Portal.',
          code: 'EMPLOYEE_PORTAL_REQUIRED'
        });
        setLoading(false);
        return;
      }

      toast.success(`Welcome back, ${res.user.fullName || 'User'}!`, 'Sign In Successful');
      onClose();

      if (onSuccess) {
        onSuccess(res.user);
        return;
      }

      // Check role redirection
      const pending = getPendingBooking();
      if (pending) {
        window.dispatchEvent(new CustomEvent('azera:open-booking'));
      } else {
        navigate('/portal/dashboard');
      }
    } catch (err) {
      setError({
        message: err.message || 'Invalid email or password. Please verify your credentials.',
        code: err.code || (err.message?.includes('Employee Portal') ? 'EMPLOYEE_PORTAL_REQUIRED' : null)
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === backdropRef.current) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white rounded-[28px] max-w-md w-full p-6 sm:p-8 overflow-hidden shadow-2xl border border-slate-100 my-8 animate-scale-in"
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer z-10"
          aria-label="Close modal"
        >
          <X className="w-5 h-5 stroke-[2.2]" />
        </button>

        {/* Brand Header */}
        <div className="text-center pt-1 mb-4">
          <div className="flex items-center justify-center gap-2.5 mb-2.5">
            <BrandMark size="md" />
            <span className="font-serif text-2xl font-bold tracking-tight text-[#211D1B]">Azera</span>
          </div>
          <h2 id="login-modal-title" className="text-2xl font-bold text-[#1E293B] tracking-tight">
            Welcome to Azera
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Sign in to manage your bookings, quotes, and celebrations.
          </p>
          {/* Crimson accent underline pill */}
          <div className="w-10 h-1 bg-[#B95650] rounded-full mx-auto mt-2.5" />
        </div>

        {/* Informative draft alert if guest was in the middle of booking */}
        {hasDraft && (
          <div className="p-3 mb-3 bg-[#FCECE8] border border-[#E8B5A6] rounded-2xl text-left flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-[#B95650] shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-bold text-[#211D1B]">Event Selection Saved</h4>
              <p className="text-[11px] text-[#756B65] mt-0.5 leading-relaxed">
                Log in to proceed with your saved event package and custom deliverables.
              </p>
            </div>
          </div>
        )}

        {/* Error message */}
        {error.message && (
          <div className="p-3 mb-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error.message}</span>
            </div>
            {error.code === 'EMPLOYEE_PORTAL_REQUIRED' && (
              <div className="pt-2 border-t border-rose-200/80 flex justify-end">
                <Link
                  to="/company/login"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#B95650] hover:bg-[#a3443e] text-white text-[11px] font-bold transition shadow-2xs cursor-pointer"
                >
                  <span>Go to Employee Portal →</span>
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Email Address */}
          <div>
            <label className="block text-xs font-bold text-[#1E293B] mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#1E293B] placeholder-[#94A3B8] text-xs sm:text-sm focus:outline-none focus:border-[#B95650] focus:ring-2 focus:ring-[#B95650]/15 transition"
              />
            </div>
          </div>

          {/* Password with Forgot Password link */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-[#1E293B]">
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  toast.info('Please contact Azera administration or your lead coordinator to reset your password.', 'Password Assistance');
                }}
                className="text-[11px] font-semibold text-[#B95650] hover:underline cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-white text-[#1E293B] placeholder-[#94A3B8] text-xs sm:text-sm focus:outline-none focus:border-[#B95650] focus:ring-2 focus:ring-[#B95650]/15 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#1E293B] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Submit Sign In button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full mt-3 py-3 rounded-full bg-[#B95650] hover:bg-[#a3443e] text-white text-xs sm:text-sm font-semibold shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <span>Signing in...</span>
            ) : (
              <>
                <span>Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {/* Divider */}
          <div className="relative my-3 pt-1">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-[11px] text-slate-400">
              <span className="bg-white px-2 font-medium">or</span>
            </div>
          </div>

          {/* Continue with Google button */}
          <button
            type="button"
            onClick={() => {
              toast.info('Google sign-in integration will be enabled with your Google Cloud Client ID.', 'Google Sign-In');
            }}
            className="w-full py-2.5 px-4 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2.5 shadow-2xs cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>
        </form>

        {/* Footer links */}
        <div className="mt-4 text-center text-xs text-[#64748B]">
          Don&apos;t have an account?{' '}
          {onSwitchToRegister ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchToRegister();
              }}
              className="font-bold text-[#B95650] hover:underline cursor-pointer ml-1"
            >
              Register here
            </button>
          ) : (
            <Link
              to="/register"
              onClick={onClose}
              className="font-bold text-[#B95650] hover:underline ml-1"
            >
              Register here
            </Link>
          )}
        </div>

        {/* Discreet Employee Portal Access */}
        <div className="mt-3.5 pt-3 border-t border-slate-100 text-center text-[11px] text-[#64748B] relative z-10">
          Are you an Azera employee?{' '}
          <Link
            to="/company/login"
            onClick={onClose}
            className="font-semibold text-[#B95650] hover:underline transition-colors ml-0.5 inline-flex items-center gap-1"
          >
            <span>Access Employee Portal</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        {/* Bottom subtle blush decorative curve accent */}
        <div className="absolute -bottom-8 -left-8 -right-8 h-14 bg-gradient-to-t from-[#B95650]/10 via-[#B95650]/5 to-transparent rounded-[100%] pointer-events-none" />
      </div>
    </div>
  );
}
