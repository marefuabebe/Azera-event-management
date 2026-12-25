import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import HomePage from './HomePage';
import LoginModal from '../components/auth/LoginModal';

export default function LoginPage() {
  const [isOpen, setIsOpen] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();

  const handleClose = () => {
    setIsOpen(false);
    const fromPath = location.state?.from?.pathname || location.state?.from;
    if (fromPath && typeof fromPath === 'string' && !fromPath.startsWith('/login') && !fromPath.startsWith('/company')) {
      navigate(fromPath, { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  };

  const handleSwitchToRegister = () => {
    navigate('/register');
  };

  return (
    <>
      <HomePage />
      <LoginModal
        isOpen={isOpen}
        onClose={handleClose}
        onSwitchToRegister={handleSwitchToRegister}
      />
    </>
  );
}
