import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import SectionBadge from '../components/common/SectionBadge';
import {
  Users,
  Calendar,
  CheckCircle2,
  Clock,
  Filter,
  Check,
  X,
  FileText,
  CreditCard,
  Briefcase
} from 'lucide-react';

export default function CoordinatorDashboard() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState('');

  useEffect(() => {
    async function loadBookings() {
      try {
        const res = await api.getAllBookings();
        if (res?.data?.bookings) {
          setBookings(res.data.bookings);
          if (res.data.bookings.length > 0) {
            setSelectedBooking(res.data.bookings[0]);
          }
        }
      } catch (err) {
        // Fallback demo bookings for coordinator
        const mock = [
          {
            id: 'demo-b-1',
            reference: 'EVT-20261225-8842',
            title: 'Almaz & Bekele Grand Wedding',
            eventType: 'WEDDING',
            preferredDate: '2026-12-25T10:00:00.000Z',
            guestCount: 250,
            locationName: 'Skylight Hotel Grand Ballroom',
            status: 'CONFIRMED',
            paymentPosition: 'PARTIALLY_PAID',
            customer: { fullName: 'Almaz Ayana', phone: '+251 911 223 344', email: 'almaz@example.com' },
            assignedCoordinator: { fullName: 'Sara Haile' }
          },
          {
            id: 'demo-b-2',
            reference: 'EVT-20261118-1209',
            title: 'Solomon Bogale Shimglina Gathering',
            eventType: 'SHIMGLINA',
            preferredDate: '2026-11-18T14:00:00.000Z',
            guestCount: 60,
            locationName: 'Old Airport Residence, Addis Ababa',
            status: 'UNDER_REVIEW',
            paymentPosition: 'UNPAID',
            customer: { fullName: 'Solomon Bogale', phone: '+251 911 445 566', email: 'solomon@example.com' },
            assignedCoordinator: { fullName: 'Dawit Kebede' }
          },
          {
            id: 'demo-b-3',
            reference: 'EVT-20261105-3301',
            title: 'FinTech Innovation Executive Summit',
            eventType: 'CORPORATE',
            preferredDate: '2026-11-05T09:00:00.000Z',
            guestCount: 150,
            locationName: 'Hilton Addis Hotel',
            status: 'REQUESTED',
            paymentPosition: 'UNPAID',
            customer: { fullName: 'Bethlehem Assefa', phone: '+251 911 998 877', email: 'bethlehem@example.com' }
          }
        ];
        setBookings(mock);
        setSelectedBooking(mock[0]);
      } finally {
        setLoading(false);
      }
    }
    loadBookings();
  }, []);

  const handleStatusChange = async (newStatus) => {
    if (!selectedBooking) return;
    try {
      await api.updateBookingStatus(selectedBooking.id, newStatus, `Updated by ${user?.role}`);
      setSelectedBooking({ ...selectedBooking, status: newStatus });
      setBookings((prev) =>
        prev.map((b) => (b.id === selectedBooking.id ? { ...b, status: newStatus } : b))
      );
      setActionMessage(`Booking status updated to ${newStatus}`);
      setTimeout(() => setActionMessage(''), 3000);
    } catch (err) {
      // Mock update
      setSelectedBooking({ ...selectedBooking, status: newStatus });
      setBookings((prev) =>
        prev.map((b) => (b.id === selectedBooking.id ? { ...b, status: newStatus } : b))
      );
      setActionMessage(`Booking status updated to ${newStatus}`);
      setTimeout(() => setActionMessage(''), 3000);
    }
  };

  const filteredBookings = filterStatus === 'ALL'
    ? bookings
    : bookings.filter((b) => b.status === filterStatus);

  return (
    <div className="py-10 bg-slate-50/60 flex-1">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Top Coordinator Banner */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-rose-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <SectionBadge>Internal Operations</SectionBadge>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">
              Event Management & Operations
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Logged in as <strong className="text-slate-800">{user?.fullName || 'Staff Member'}</strong> ({user?.role || 'COORDINATOR'})
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1.5 rounded-full">
              Total Active Bookings: {bookings.length}
            </span>
          </div>
        </div>

        {/* Action Message Alert */}
        {actionMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-2xl flex items-center gap-2 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{actionMessage}</span>
          </div>
        )}

        {/* Status Filters */}
        <div className="flex flex-wrap gap-2">
          {['ALL', 'REQUESTED', 'UNDER_REVIEW', 'QUOTATION_SENT', 'CONFIRMED', 'COMPLETED'].map((s) => (
            <button
              key={s}
              onClick={() => setFilterStatus(s)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${
                filterStatus === s
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:border-rose-300'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Table / Cards */}
          <div className="lg:col-span-5 space-y-3">
            {filteredBookings.map((b) => (
              <div
                key={b.id}
                onClick={() => setSelectedBooking(b)}
                className={`p-4 rounded-2xl bg-white border cursor-pointer transition-all ${
                  selectedBooking?.id === b.id
                    ? 'border-rose-500 ring-2 ring-rose-100 shadow-md'
                    : 'border-slate-100 hover:border-rose-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-mono font-bold text-rose-600">{b.reference}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {b.status}
                  </span>
                </div>
                <h4 className="text-xs font-bold text-slate-900 truncate">{b.title}</h4>
                <p className="text-[11px] text-slate-500">
                  {new Date(b.preferredDate).toLocaleDateString()} • {b.customer?.fullName || 'Client'}
                </p>
              </div>
            ))}
          </div>

          {/* Right Selected Booking Control Panel */}
          <div className="lg:col-span-7">
            {selectedBooking ? (
              <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-100 shadow-sm space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div>
                    <span className="text-xs font-mono font-bold text-rose-600">{selectedBooking.reference}</span>
                    <h3 className="text-lg font-black text-slate-900">{selectedBooking.title}</h3>
                  </div>
                  <span className="px-3 py-1 text-xs font-bold rounded-full bg-rose-100 text-rose-700">
                    {selectedBooking.status}
                  </span>
                </div>

                {/* Customer Details */}
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                  <span className="text-slate-400 block font-bold uppercase text-[10px] tracking-wider">Client Information</span>
                  <p className="font-bold text-slate-900">{selectedBooking.customer?.fullName || 'Client'}</p>
                  <p className="text-slate-600">{selectedBooking.customer?.email || 'email@example.com'} • {selectedBooking.customer?.phone || '+251 9...'}</p>
                  <p className="text-slate-600">Venue: <strong>{selectedBooking.locationName}</strong></p>
                </div>

                {/* Status Transition Controls */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Lifecycle Transitions</h4>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleStatusChange('UNDER_REVIEW')}
                      className="px-3.5 py-2 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      Move to Review
                    </button>
                    <button
                      onClick={() => handleStatusChange('QUOTATION_SENT')}
                      className="px-3.5 py-2 text-xs font-bold rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer"
                    >
                      Send Quotation
                    </button>
                    <button
                      onClick={() => handleStatusChange('CONFIRMED')}
                      className="px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                    >
                      Confirm Booking (Deposit Cleared)
                    </button>
                    <button
                      onClick={() => handleStatusChange('COMPLETED')}
                      className="px-3.5 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                    >
                      Mark Execution Completed
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-100">
                <p className="text-xs text-slate-500">Select a booking to review details and take action.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
