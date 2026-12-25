import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { X, Mail, Lock, Phone, User, Eye, EyeOff, AlertCircle, Sparkles, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import BrandMark from '../common/BrandMark';
import { getPendingBooking, hasPendingBooking } from '../../utils/pendingBookingStorage';

export default function RegisterModal({ isOpen, onClose, onSuccess, onSwitchToLogin }) {
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const backdropRef = useRef(null);

  const { register } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const hasDraft = hasPendingBooking();

  // Reset state on open/close
  useEffect(() => {
    if (isOpen) {
      setError('');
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
    setError('');

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match. Please verify your password confirmation.');
      return;
    }

    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);

    try {
      const res = await register({
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        password: formData.password
      });

      toast.success('Your account has been created successfully! Please verify your email.', 'Registration Successful');
      onClose();

      if (onSuccess) {
        onSuccess(res?.user);
        return;
      }

      const pending = getPendingBooking();
      if (pending) {
        navigate('/verify-email?registered=1&redirect=booking');
      } else {
        navigate('/verify-email?registered=1');
      }
    } catch (err) {
      setError(err.message || 'Registration failed. Please check your details and try again.');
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
      aria-labelledby="register-modal-title"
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
          <h2 id="register-modal-title" className="text-2xl font-bold text-[#1E293B] tracking-tight">
            Create an Account
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Join Azera and start planning your memorable events.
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
                Create an account to submit your celebration request and save your custom service deliverables.
              </p>
            </div>
          </div>
        )}

        {/* Error message */}
        {error && (
          <div className="p-3 mb-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Full Name */}
          <div>
            <label className="block text-xs font-bold text-[#1E293B] mb-1">
              Full Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
              <input
                type="text"
                required
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                placeholder="e.g. Almaz Ayana"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#1E293B] placeholder-[#94A3B8] text-xs sm:text-sm focus:outline-none focus:border-[#B95650] focus:ring-2 focus:ring-[#B95650]/15 transition"
              />
            </div>
          </div>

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
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="name@example.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#1E293B] placeholder-[#94A3B8] text-xs sm:text-sm focus:outline-none focus:border-[#B95650] focus:ring-2 focus:ring-[#B95650]/15 transition"
              />
            </div>
          </div>

          {/* Phone Number */}
          <div>
            <label className="block text-xs font-bold text-[#1E293B] mb-1">
              Phone Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
              <input
                type="tel"
                required
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="+251 9..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-[#1E293B] placeholder-[#94A3B8] text-xs sm:text-sm focus:outline-none focus:border-[#B95650] focus:ring-2 focus:ring-[#B95650]/15 transition"
              />
            </div>
          </div>

          {/* Password */}
          <div>
            <label className="block text-xs font-bold text-[#1E293B] mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="At least 8 characters"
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

          {/* Confirm Password */}
          <div>
            <label className="block text-xs font-bold text-[#1E293B] mb-1">
              Confirm Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[1.75]" />
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={formData.confirmPassword}
                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                placeholder="Repeat your password"
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-white text-[#1E293B] placeholder-[#94A3B8] text-xs sm:text-sm focus:outline-none focus:border-[#B95650] focus:ring-2 focus:ring-[#B95650]/15 transition"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#1E293B] cursor-pointer"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-3 py-3 rounded-full bg-[#B95650] hover:bg-[#a3443e] text-white text-xs sm:text-sm font-semibold shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <span>Creating Account...</span>
            ) : (
              <>
                <span>Create Account</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Footer links */}
        <div className="mt-4 text-center text-xs text-[#64748B]">
          Already have an account?{' '}
          {onSwitchToLogin ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchToLogin();
              }}
              className="font-bold text-[#B95650] hover:underline cursor-pointer ml-1"
            >
              Sign In
            </button>
          ) : (
            <Link
              to="/login"
              onClick={onClose}
              className="font-bold text-[#B95650] hover:underline ml-1"
            >
              Sign In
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
