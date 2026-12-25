import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export default function RoleRoute({ children, allowedRoles = [] }) {
  const { user } = useAuth();

  if (!user) {
    return null; // ProtectedRoute will handle redirect
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mb-4 text-2xl font-bold border border-rose-200">
          !
        </div>
        <h2 className="text-2xl font-bold text-slate-800 tracking-tight">Access Restricted</h2>
        <p className="mt-2 text-slate-500 max-w-md text-sm leading-relaxed">
          Your current account role (<span className="font-semibold text-slate-700">{user.role}</span>) is not authorized to access this operational module according to Azera RBAC policies.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            to={user.role === 'CUSTOMER' ? '/portal/dashboard' : '/company/dashboard'}
            className="px-5 py-2.5 bg-[#F50046] hover:bg-[#d0003b] text-white text-sm font-semibold rounded-lg shadow-sm transition-colors"
          >
            Return to Authorized Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return children;
}
