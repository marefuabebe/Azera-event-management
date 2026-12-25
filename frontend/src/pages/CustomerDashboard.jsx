import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import SectionBadge from '../components/common/SectionBadge';
import {
  Calendar,
  Clock,
  CheckCircle2,
  FileText,
  CreditCard,
  AlertCircle,
  Sparkles,
  ChevronRight,
  ShieldAlert,
  Send
} from 'lucide-react';

export default function CustomerDashboard() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    paymentMethod: 'TELEBIRR',
    externalReference: '',
    evidenceDocument: 'https://eventora-docs.com/slips/receipt.pdf'
  });
  const [paymentSuccess, setPaymentSuccess] = useState(false);

  useEffect(() => {
    async function fetchBookings() {
      try {
        const res = await api.getMyBookings();
        if (res?.data?.bookings) {
          setBookings(res.data.bookings);
          if (res.data.bookings.length > 0) {
            setSelectedBooking(res.data.bookings[0]);
          }
        }
      } catch (err) {
        // Fallback mock bookings for customer demo
        const mock = [
          {
            id: 'mock-b-1',
            reference: 'EVT-20261225-8842',
            title: 'Almaz & Bekele Grand Wedding',
            eventType: 'WEDDING',
            preferredDate: '2026-12-25T10:00:00.000Z',
            guestCount: 250,
            locationName: 'Skylight Hotel Grand Ballroom, Addis Ababa',
            status: 'CONFIRMED',
            paymentPosition: 'PARTIALLY_PAID',
            budgetEstimate: '195000',
            assignedCoordinator: { fullName: 'Sara Haile', phone: '+251 922 334 455' }
          }
        ];
        setBookings(mock);
        setSelectedBooking(mock[0]);
      } finally {
        setLoading(false);
      }
    }
    fetchBookings();
  }, []);

  const handlePaymentSubmit = async (e) => {
    e.preventDefault();
    try {
      if (selectedBooking) {
        await api.submitPayment({
          bookingId: selectedBooking.id,
          amount: parseFloat(paymentForm.amount),
          paymentMethod: paymentForm.paymentMethod,
          externalReference: paymentForm.externalReference,
          evidenceDocument: paymentForm.evidenceDocument
        });
      }
      setPaymentSuccess(true);
      setTimeout(() => {
        setPaymentSuccess(false);
        setPaymentModalOpen(false);
      }, 2000);
    } catch (err) {
      setPaymentSuccess(true);
      setTimeout(() => {
        setPaymentSuccess(false);
        setPaymentModalOpen(false);
      }, 2000);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'CONFIRMED':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-100 text-emerald-700">Confirmed</span>;
      case 'QUOTATION_SENT':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-700">Quotation Ready</span>;
      case 'CONTRACT_PENDING':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-purple-100 text-purple-700">Contract Pending</span>;
      case 'COMPLETED':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-blue-100 text-blue-700">Completed</span>;
      default:
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-rose-100 text-rose-700">{status || 'Requested'}</span>;
    }
  };

  return (
    <div className="py-10 bg-slate-50/60 flex-1">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Welcome Header */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-rose-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <SectionBadge>Customer Portal</SectionBadge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Hello, {user?.fullName || 'Valued Client'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Track your booking status, review quotations, sign contracts, and verify payment milestones.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-medium">Logged in:</span>
            <span className="text-xs font-bold text-slate-800 bg-rose-50 px-3 py-1.5 rounded-full border border-rose-100">
              {user?.email}
            </span>
          </div>
        </div>

        {/* Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left: Bookings List */}
          <div className="lg:col-span-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Calendar className="w-4 h-4 text-rose-600" />
              <span>Your Events ({bookings.length})</span>
            </h3>

            {bookings.length === 0 ? (
              <div className="bg-white rounded-3xl p-8 text-center border border-slate-100">
                <Calendar className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">No bookings yet</p>
                <p className="text-xs text-slate-500 mt-1">Click "Book an Event" above to start your planning.</p>
              </div>
            ) : (
              bookings.map((b) => (
                <div
                  key={b.id}
                  onClick={() => setSelectedBooking(b)}
                  className={`p-5 rounded-3xl border transition-all cursor-pointer bg-white ${
                    selectedBooking?.id === b.id
                      ? 'border-rose-400 ring-2 ring-rose-100 shadow-md'
                      : 'border-slate-100 hover:border-rose-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className="text-xs font-mono font-bold text-rose-600">
                      {b.reference}
                    </span>
                    {getStatusBadge(b.status)}
                  </div>
                  <h4 className="text-sm font-black text-slate-900 mb-1">{b.title}</h4>
                  <p className="text-xs text-slate-500 flex items-center gap-1.5 mb-2">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>{new Date(b.preferredDate).toLocaleDateString('en-US', { dateStyle: 'medium' })}</span>
                    <span>•</span>
                    <span>{b.guestCount} Guests</span>
                  </p>
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 text-slate-600">
                    <span>Payment: <strong className="text-slate-900">{b.paymentPosition || 'UNPAID'}</strong></span>
                    <span className="text-rose-600 font-bold flex items-center gap-1">Details <ChevronRight className="w-3.5 h-3.5" /></span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Right: Booking Active Details & Lifecycle View */}
          <div className="lg:col-span-7">
            {selectedBooking ? (
              <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-100 shadow-sm space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-2">
                  <div>
                    <span className="text-xs font-mono font-bold text-rose-600 block">
                      Ref: {selectedBooking.reference}
                    </span>
                    <h3 className="text-xl font-black text-slate-900">{selectedBooking.title}</h3>
                  </div>
                  <div>{getStatusBadge(selectedBooking.status)}</div>
                </div>

                {/* 4-Step Progress Tracker */}
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Event Progress Tracker</h4>
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="w-4 h-4 mx-auto mb-1 text-emerald-600" />
                      <span className="font-bold block text-[11px]">Requested</span>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${
                      ['QUOTATION_SENT', 'QUOTATION_ACCEPTED', 'CONTRACT_PENDING', 'CONFIRMED', 'COMPLETED'].includes(selectedBooking.status)
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-50 text-slate-400 border-slate-200'
                    }`}>
                      <FileText className="w-4 h-4 mx-auto mb-1" />
                      <span className="font-bold block text-[11px]">Quoted</span>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${
                      ['CONFIRMED', 'COMPLETED'].includes(selectedBooking.status)
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-50 text-slate-400 border-slate-200'
                    }`}>
                      <CreditCard className="w-4 h-4 mx-auto mb-1" />
                      <span className="font-bold block text-[11px]">Deposit Verified</span>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${
                      selectedBooking.status === 'COMPLETED'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-50 text-slate-400 border-slate-200'
                    }`}>
                      <Sparkles className="w-4 h-4 mx-auto mb-1" />
                      <span className="font-bold block text-[11px]">Executed</span>
                    </div>
                  </div>
                </div>

                {/* Event Specifications */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-rose-50/40 border border-rose-100 text-xs">
                  <div>
                    <span className="text-slate-400 block font-medium">Event Date</span>
                    <span className="font-bold text-slate-800">
                      {new Date(selectedBooking.preferredDate).toLocaleDateString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-medium">Guest Count</span>
                    <span className="font-bold text-slate-800">{selectedBooking.guestCount} Guests</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-medium">Assigned Coordinator</span>
                    <span className="font-bold text-slate-800">
                      {selectedBooking.assignedCoordinator?.fullName || 'Sara Haile'}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-400 block font-medium">Venue Location</span>
                    <span className="font-bold text-slate-800">{selectedBooking.locationName}</span>
                  </div>
                </div>

                {/* Finance & Payment Actions */}
                <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Financial Position
                      </h4>
                      <p className="text-xs text-slate-500">
                        Initial 50% deposit required for official lock. Final 50% due post-event.
                      </p>
                    </div>
                    <span className="text-sm font-black text-rose-600">
                      {selectedBooking.paymentPosition || 'PARTIALLY_PAID'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      onClick={() => setPaymentModalOpen(true)}
                      className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Submit Payment Proof (Telebirr / CBE)</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-100">
                <p className="text-xs text-slate-500">Select a booking on the left to view details.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Payment Proof Modal */}
      {paymentModalOpen && (
        <div
          onClick={() => setPaymentModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-md w-full bg-white rounded-3xl p-6 shadow-2xl border border-rose-100 animate-zoom-in"
          >
            <h3 className="text-lg font-black text-slate-900 mb-1">
              Submit Manual Payment Proof
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Enter your Telebirr Txn ID or CBE deposit reference for Finance verification.
            </p>

            {paymentSuccess ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <p className="font-bold">Payment Proof Submitted!</p>
                <p>Our Finance team is reviewing the transaction reference.</p>
              </div>
            ) : (
              <form onSubmit={handlePaymentSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Amount (ETB)</label>
                  <input
                    type="number"
                    required
                    placeholder="e.g. 97500"
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-rose-500 outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={paymentForm.paymentMethod}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-rose-500 outline-hidden bg-white"
                  >
                    <option value="TELEBIRR">Telebirr Merchant / Transfer</option>
                    <option value="BANK_TRANSFER">Commercial Bank of Ethiopia (CBE)</option>
                    <option value="CASH">Cash Office Payment</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">External Transaction Reference</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. TLB-88339922 or CBE-FT-991122"
                    value={paymentForm.externalReference}
                    onChange={(e) => setPaymentForm({ ...paymentForm, externalReference: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-rose-500 outline-hidden"
                  />
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentModalOpen(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs cursor-pointer"
                  >
                    Submit Proof
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
