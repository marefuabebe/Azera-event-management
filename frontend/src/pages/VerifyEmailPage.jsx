import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, Mail, ShieldAlert, Sparkles, ArrowRight } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import BrandMark from '../components/common/BrandMark';
import { getPendingBooking, hasPendingBooking } from '../utils/pendingBookingStorage';

const STATES = {
  PENDING_INBOX: 'PENDING_INBOX',
  VERIFYING: 'VERIFYING',
  SUCCESS: 'SUCCESS',
  ALREADY_VERIFIED: 'ALREADY_VERIFIED',
  EXPIRED: 'EXPIRED',
  INVALID: 'INVALID',
  ERROR: 'ERROR'
};

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const registered = searchParams.get('registered') === '1';
  const { user, setUser } = useAuth();
  const navigate = useNavigate();

  const isBookingRedirect = searchParams.get('redirect') === 'booking';

  const [status, setStatus] = useState(token ? STATES.VERIFYING : STATES.PENDING_INBOX);
  const [message, setMessage] = useState('');
  const [resendEmail, setResendEmail] = useState(user?.email || '');
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState('');
  const [resendError, setResendError] = useState('');

  useEffect(() => {
    if (user?.email && !resendEmail) {
      setResendEmail(user.email);
    }
  }, [user, resendEmail]);

  useEffect(() => {
    if (!token) {
      if (registered) {
        setStatus(STATES.PENDING_INBOX);
        setMessage('We sent a verification link to your email. It expires in 24 hours.');
      }
      return;
    }

    let cancelled = false;

    async function runVerification() {
      setStatus(STATES.VERIFYING);
      setMessage('Confirming your Azera email address...');
      try {
        const res = await api.verifyEmail(token);
        if (cancelled) return;
        const nextStatus = res?.data?.status === 'ALREADY_VERIFIED' ? STATES.ALREADY_VERIFIED : STATES.SUCCESS;
        setStatus(nextStatus);
        setMessage(res.message || 'Your email has been verified.');
        if (res?.data?.user) {
          setUser(res.data.user);
        } else {
          try {
            const me = await api.getCurrentUser();
            if (me?.data?.user) setUser(me.data.user);
          } catch {
            // Public verification does not require an active session.
          }
        }
      } catch (err) {
        if (cancelled) return;
        const code = err?.data?.code;
        if (code === 'EXPIRED_TOKEN') {
          setStatus(STATES.EXPIRED);
          setMessage(err.message || 'This verification link has expired.');
        } else if (code === 'INVALID_TOKEN') {
          setStatus(STATES.INVALID);
          setMessage(err.message || 'This verification link is invalid.');
        } else {
          setStatus(STATES.ERROR);
          setMessage(err.message || 'We could not verify this email right now.');
        }
      }
    }

    runVerification();
    return () => {
      cancelled = true;
    };
  }, [token, registered, setUser]);

  const handleResend = async (e) => {
    e.preventDefault();
    setResending(true);
    setResendNotice('');
    setResendError('');
    try {
      const res = await api.resendVerification(resendEmail);
      if (res?.data?.status === 'ALREADY_VERIFIED') {
        setStatus(STATES.ALREADY_VERIFIED);
        setMessage(res.message);
      } else {
        setResendNotice(res.message || 'If an account exists, a new verification email is on the way.');
      }
    } catch (err) {
      setResendError(err.message || 'Unable to resend the verification email.');
    } finally {
      setResending(false);
    }
  };

  const handleProceedAfterSuccess = () => {
    if (isBookingRedirect) {
      const pending = getPendingBooking();
      const targetUrl = pending?.returnUrl || '/packages?action=booking';
      navigate(targetUrl.includes('?') ? `${targetUrl}&action=booking` : `${targetUrl}?action=booking`);
    } else if (user?.role && user.role !== 'CUSTOMER') {
      navigate('/company/dashboard');
    } else {
      navigate('/portal/dashboard');
    }
  };

  const icon = {
    [STATES.VERIFYING]: <Loader2 className="w-7 h-7 text-[#C85F58] animate-spin" />,
    [STATES.SUCCESS]: <CheckCircle2 className="w-7 h-7 text-emerald-600" />,
    [STATES.ALREADY_VERIFIED]: <CheckCircle2 className="w-7 h-7 text-emerald-600" />,
    [STATES.PENDING_INBOX]: <Mail className="w-7 h-7 text-[#C85F58]" />,
    [STATES.EXPIRED]: <ShieldAlert className="w-7 h-7 text-amber-600" />,
    [STATES.INVALID]: <AlertCircle className="w-7 h-7 text-red-500" />,
    [STATES.ERROR]: <AlertCircle className="w-7 h-7 text-red-500" />
  }[status];

  const title = {
    [STATES.VERIFYING]: 'Verifying your email',
    [STATES.SUCCESS]: 'Email verified',
    [STATES.ALREADY_VERIFIED]: 'Already verified',
    [STATES.PENDING_INBOX]: 'Check your inbox',
    [STATES.EXPIRED]: 'Link expired',
    [STATES.INVALID]: 'Invalid verification link',
    [STATES.ERROR]: 'Verification unavailable'
  }[status];

  const showResend = status !== STATES.VERIFYING && status !== STATES.SUCCESS && status !== STATES.ALREADY_VERIFIED;

  return (
    <div className="py-16 bg-[#F7F2EC] flex-1 flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-[#FFFDFC] rounded-[24px] p-8 border border-[#E8DDD3] shadow-[0_12px_32px_rgba(33,29,27,0.06)]">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-3">
            <BrandMark size={44} />
          </div>
          <div className="w-12 h-12 rounded-full bg-[#FCECE8] mx-auto mb-3 flex items-center justify-center">
            {icon}
          </div>
          <h2 className="font-sans font-black text-2xl text-[#211D1B]">{title}</h2>
          <p className="text-xs text-[#756B65] mt-2 leading-relaxed">
            {message || 'Use your Azera verification link or request a new email below.'}
          </p>
        </div>

        {/* Informative banner for customers completing booking requests */}
        {isBookingRedirect && status !== STATES.SUCCESS && (
          <div className="p-3.5 mb-5 bg-[#FCECE8] border border-[#E8B5A6] rounded-2xl text-left flex items-start gap-2.5 shadow-2xs">
            <Sparkles className="w-4 h-4 text-[#B95650] shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-bold text-[#211D1B]">Verification Required for Booking</h4>
              <p className="text-xs text-[#756B65] mt-0.5 leading-relaxed">
                Email verification is required before submitting your booking request. Your selected services remain securely saved.
              </p>
            </div>
          </div>
        )}

        {status === STATES.SUCCESS && (
          <button
            type="button"
            onClick={handleProceedAfterSuccess}
            className="w-full py-3 rounded-full bg-[#B95650] hover:bg-[#a84842] text-white font-semibold text-xs shadow-sm hover:shadow-md transition cursor-pointer flex items-center justify-center gap-2"
          >
            <span>{isBookingRedirect ? 'Continue to Complete Booking Request' : 'Continue to Azera'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}

        {status === STATES.ALREADY_VERIFIED && (
          <Link
            to={isBookingRedirect ? "/login?redirect=booking" : "/login"}
            className="block w-full py-3 rounded-full bg-[#B95650] hover:bg-[#a84842] text-white font-semibold text-xs text-center shadow-sm hover:shadow-md transition"
          >
            {isBookingRedirect ? 'Sign In & Complete Booking' : 'Sign in'}
          </Link>
        )}

        {showResend && (
          <form onSubmit={handleResend} className="space-y-3">
            {resendNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs">
                {resendNotice}
              </div>
            )}
            {resendError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{resendError}</span>
              </div>
            )}
            <label className="block text-xs font-bold text-[#211D1B]">Email address</label>
            <input
              type="email"
              required
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-[#E8DDD3] bg-[#F7F2EC] focus:bg-[#FFFDFC] text-[#211D1B] focus:border-[#B95650] focus:ring-1 focus:ring-[#B95650] outline-hidden transition"
            />
            <button
              type="submit"
              disabled={resending}
              className="w-full py-3 rounded-full bg-[#B95650] hover:bg-[#a84842] text-white font-semibold text-xs shadow-sm hover:shadow-md transition cursor-pointer disabled:opacity-50"
            >
              {resending ? 'Sending...' : 'Resend verification email'}
            </button>
          </form>
        )}

        <div className="mt-6 text-center text-xs text-[#756B65]">
          <Link to={isBookingRedirect ? "/login?redirect=booking" : "/login"} className="font-semibold text-[#B95650] hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
