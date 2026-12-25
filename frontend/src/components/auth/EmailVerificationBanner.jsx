import React, { useState } from 'react';
import { AlertCircle, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

export default function EmailVerificationBanner() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  if (!user || user.role !== 'CUSTOMER' || user.emailStatus === 'VERIFIED') {
    return null;
  }

  const handleResend = async () => {
    setLoading(true);
    setNotice('');
    setError('');
    try {
      const res = await api.resendVerification(user.email);
      setNotice(res.message || 'A new verification email has been sent.');
    } catch (err) {
      setError(err.message || 'Unable to resend verification email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mb-6 rounded-2xl border border-[#E8B5A6] bg-[#FCECE8] px-4 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-start gap-3 flex-1">
          <div className="w-9 h-9 rounded-xl bg-[#FFFDFC] text-[#B95650] flex items-center justify-center shrink-0 border border-[#E8B5A6]">
            <Mail className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#211D1B]">Verify your email to continue</p>
            <p className="text-[11px] text-[#756B65] mt-0.5 leading-relaxed">
              Bookings, messages, contracts, and payments stay locked until <span className="font-semibold text-[#211D1B]">{user.email}</span> is verified.
            </p>
            {notice && <p className="text-[11px] text-emerald-700 mt-1">{notice}</p>}
            {error && (
              <p className="text-[11px] text-red-600 mt-1 flex items-center gap-1">
                <AlertCircle className="w-3 h-3" />
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResend}
            disabled={loading}
            className="px-3.5 py-2 rounded-full bg-[#B95650] hover:bg-[#A34741] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {loading ? 'Sending...' : 'Resend email'}
          </button>
          <Link
            to="/verify-email?registered=1"
            className="px-3.5 py-2 rounded-full bg-[#FFFDFC] border border-[#E8B5A6] text-[#B95650] text-[11px] font-semibold hover:bg-white"
          >
            Open help
          </Link>
        </div>
      </div>
    </div>
  );
}
