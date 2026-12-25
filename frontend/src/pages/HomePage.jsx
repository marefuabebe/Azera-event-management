import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import HeroSection from '../components/home/HeroSection';
import ServicesSection from '../components/home/ServicesSection';
import PackagesSection from '../components/home/PackagesSection';
import HowItWorksSection from '../components/home/HowItWorksSection';
import GallerySection from '../components/home/GallerySection';
import TestimonialsSection from '../components/home/TestimonialsSection';
import FaqSection from '../components/home/FaqSection';
import CtaBannerSection from '../components/home/CtaBannerSection';
import BookingModal from '../components/booking/BookingModal';
import { useAuth } from '../context/AuthContext';
import { isCustomerEmailUnverified } from '../utils/emailVerification';
import { getPendingBooking } from '../utils/pendingBookingStorage';

export default function HomePage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [bookingCategory, setBookingCategory] = useState('WEDDING');
  const [bookingServices, setBookingServices] = useState([]);

  // Automatically reopen Booking Request Modal and restore selections if returning from login/verification
  useEffect(() => {
    const action = searchParams.get('action');
    const pending = getPendingBooking();
    if (action === 'booking' && pending && user && !isCustomerEmailUnverified(user)) {
      if (pending?.selectedPackage) {
        setSelectedPackage(pending.selectedPackage);
      }
      if (pending?.eventType) {
        setBookingCategory(pending.eventType);
      }
      if (pending?.selectedServiceIds && Array.isArray(pending.selectedServiceIds)) {
        setBookingServices(pending.selectedServiceIds);
      }
      setIsBookingOpen(true);
    }
  }, [searchParams, user]);

  const handleOpenBooking = () => {
    setSelectedPackage(null);
    setBookingCategory('WEDDING');
    setBookingServices([]);
    setIsBookingOpen(true);
  };

  const handleSelectPackage = (pkg) => {
    setSelectedPackage(pkg);
    setBookingCategory(pkg.eventType || 'WEDDING');
    setBookingServices([]);
    setIsBookingOpen(true);
  };

  const handleSelectCategory = (cat) => {
    setSelectedPackage(null);
    setBookingCategory(cat.eventType || cat.id);
    setBookingServices(cat.services ? cat.services.map((s) => s.id) : []);
    setIsBookingOpen(true);
  };

  const handleExploreServices = () => {
    const el = document.getElementById('services');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <main className="flex-1 w-full overflow-hidden">
      {/* 1. Hero Section */}
      <HeroSection
        onOpenBooking={handleOpenBooking}
        onExploreServices={handleExploreServices}
      />

      {/* 2. Our 10 Event Categories Section */}
      <ServicesSection onSelectCategory={handleSelectCategory} />

      {/* 3. Featured Packages Section */}
      <PackagesSection onSelectPackage={handleSelectPackage} />

      {/* 4. How It Works Section */}
      <HowItWorksSection />

      {/* 5. Featured Events Gallery */}
      <GallerySection />

      {/* 6. Customer Testimonials */}
      <TestimonialsSection />

      {/* 7. Frequently Asked Questions */}
      <FaqSection />

      {/* 8. Booking Call-To-Action Banner */}
      <CtaBannerSection onOpenBooking={handleOpenBooking} />

      {/* Interactive Booking Modal */}
      <BookingModal
        key={selectedPackage?.id || 'home-booking-modal'}
        isOpen={isBookingOpen}
        onClose={() => setIsBookingOpen(false)}
        preselectedPackage={selectedPackage}
        initialCategory={bookingCategory}
        initialSelectedServices={bookingServices}
      />
    </main>
  );
}
