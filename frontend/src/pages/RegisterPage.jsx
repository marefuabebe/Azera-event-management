import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import HomePage from './HomePage';
import RegisterModal from '../components/auth/RegisterModal';

export default function RegisterPage() {
  const [isOpen, setIsOpen] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();

  const handleClose = () => {
    setIsOpen(false);
    const fromPath = location.state?.from?.pathname || location.state?.from;
    if (fromPath && typeof fromPath === 'string' && !fromPath.startsWith('/register') && !fromPath.startsWith('/login')) {
      navigate(fromPath, { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  };

  const handleSwitchToLogin = () => {
    navigate('/login');
  };

  return (
    <>
      <HomePage />
      <RegisterModal
        isOpen={isOpen}
        onClose={handleClose}
        onSwitchToLogin={handleSwitchToLogin}
      />
    </>
  );
}
