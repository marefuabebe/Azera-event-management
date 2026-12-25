import React, { useState, useEffect } from 'react';
import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import Navbar from '../components/common/Navbar';
import Footer from '../components/common/Footer';
import BookingModal from '../components/booking/BookingModal';
import LoginModal from '../components/auth/LoginModal';
import RegisterModal from '../components/auth/RegisterModal';
import CompanyLoginModal from '../components/auth/CompanyLoginModal';
import { useAuth } from '../context/AuthContext';
import { isCustomerEmailUnverified } from '../utils/emailVerification';
import { getPendingBooking } from '../utils/pendingBookingStorage';

export default function PublicLayout() {
  const [globalBookingOpen, setGlobalBookingOpen] = useState(false);
  const [globalLoginOpen, setGlobalLoginOpen] = useState(false);
  const [globalRegisterOpen, setGlobalRegisterOpen] = useState(false);
  const [globalCompanyLoginOpen, setGlobalCompanyLoginOpen] = useState(false);

  const openBooking = () => setGlobalBookingOpen(true);
  const openLogin = () => {
    setGlobalRegisterOpen(false);
    setGlobalCompanyLoginOpen(false);
    setGlobalLoginOpen(true);
  };
  const openRegister = () => {
    setGlobalLoginOpen(false);
    setGlobalCompanyLoginOpen(false);
    setGlobalRegisterOpen(true);
  };
  const openCompanyLogin = () => {
    setGlobalLoginOpen(false);
    setGlobalRegisterOpen(false);
    setGlobalCompanyLoginOpen(true);
  };

  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { user } = useAuth();

  // Global event listeners for modal triggers from anywhere in the app
  useEffect(() => {
    const handleOpenLogin = () => {
      setGlobalRegisterOpen(false);
      setGlobalCompanyLoginOpen(false);
      setGlobalLoginOpen(true);
    };
    const handleOpenRegister = () => {
      setGlobalLoginOpen(false);
      setGlobalCompanyLoginOpen(false);
      setGlobalRegisterOpen(true);
    };
    const handleOpenCompanyLogin = () => {
      setGlobalLoginOpen(false);
      setGlobalRegisterOpen(false);
      setGlobalCompanyLoginOpen(true);
    };
    const handleOpenBooking = () => setGlobalBookingOpen(true);

    window.addEventListener('azera:open-login', handleOpenLogin);
    window.addEventListener('azera:open-register', handleOpenRegister);
    window.addEventListener('azera:open-company-login', handleOpenCompanyLogin);
    window.addEventListener('azera:open-booking', handleOpenBooking);

    return () => {
      window.removeEventListener('azera:open-login', handleOpenLogin);
      window.removeEventListener('azera:open-register', handleOpenRegister);
      window.removeEventListener('azera:open-company-login', handleOpenCompanyLogin);
      window.removeEventListener('azera:open-booking', handleOpenBooking);
    };
  }, []);

  // Auto-reopen modal on pages without their own page-level booking modal (e.g. /about, /contact, /how-it-works)
  useEffect(() => {
    const action = searchParams.get('action');
    const pending = getPendingBooking();
    const pagesWithOwnModal = ['/', '/packages', '/services'];
    if (!pagesWithOwnModal.includes(location.pathname) && action === 'booking' && pending && user && !isCustomerEmailUnverified(user)) {
      setGlobalBookingOpen(true);
    }
  }, [searchParams, user, location.pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-800 font-sans">
      {/* Public Navigation Header */}
      <Navbar onOpenBooking={openBooking} onOpenLogin={openLogin} onOpenRegister={openRegister} />

      {/* Main Public Page Content */}
      <div className="flex-1 flex flex-col">
        <Outlet context={{ onOpenBooking: openBooking, onOpenLogin: openLogin, onOpenRegister: openRegister }} />
      </div>

      {/* Public Footer */}
      <Footer />

      {/* Public Booking Request Modal */}
      <BookingModal
        isOpen={globalBookingOpen}
        onClose={() => setGlobalBookingOpen(false)}
      />

      {/* Public Login Pop-up Modal */}
      <LoginModal
        isOpen={globalLoginOpen}
        onClose={() => setGlobalLoginOpen(false)}
        onSwitchToRegister={openRegister}
      />

      {/* Public Register Pop-up Modal */}
      <RegisterModal
        isOpen={globalRegisterOpen}
        onClose={() => setGlobalRegisterOpen(false)}
        onSwitchToLogin={openLogin}
      />

      {/* Internal Staff Company Login Pop-up Modal */}
      <CompanyLoginModal
        isOpen={globalCompanyLoginOpen}
        onClose={() => setGlobalCompanyLoginOpen(false)}
      />
    </div>
  );
}
