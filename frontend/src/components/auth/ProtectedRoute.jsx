import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export default function ProtectedRoute({ children, portalType = 'customer' }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-[#F50046] border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm font-medium text-slate-500 tracking-wide">Verifying Azera session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const loginPath = portalType === 'company' ? '/company/login' : '/login';
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  // Cross-portal prevention: Customer accessing company portal, or staff accessing customer portal
  if (portalType === 'company' && user.role === 'CUSTOMER') {
    return <Navigate to="/portal/dashboard" replace />;
  }

  if (portalType === 'customer' && user.role !== 'CUSTOMER') {
    return <Navigate to="/company/dashboard" replace />;
  }

  return children;
}
