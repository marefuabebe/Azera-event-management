import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Load verified user identity directly from backend HTTP-only cookie on mount
  useEffect(() => {
    async function loadUser() {
      try {
        const res = await api.getCurrentUser();
        if (res && res.data && res.data.user) {
          setUser(res.data.user);
        } else {
          setUser(null);
        }
      } catch (err) {
        setUser(null);
      } finally {
        setLoading(false);
      }
    }
    loadUser();
  }, []);

  const login = async (email, password, portal) => {
    const res = await api.login({ email, password, portal });
    if (res && res.data && res.data.user) {
      setUser(res.data.user);
      return { success: true, user: res.data.user };
    }
    throw new Error('Invalid login response');
  };

  const register = async (userData) => {
    const res = await api.register(userData);
    if (res && res.data && res.data.user) {
      setUser(res.data.user);
      return { success: true, user: res.data.user };
    }
    throw new Error('Registration failed');
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch (err) {
      console.warn('Logout notification error:', err);
    } finally {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, setUser, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
