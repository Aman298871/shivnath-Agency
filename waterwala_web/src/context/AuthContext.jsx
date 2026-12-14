import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getStoredTokens, setStoredTokens } from '../services/api';
import { storeApi } from '../services/storeApi';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const tokens = getStoredTokens();
    if (!tokens?.access) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const me = await storeApi.getMe();
      setUser(me);
      return me;
    } catch {
      setStoredTokens(null);
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email, password) => {
    const data = await storeApi.login({ email, password });
    setStoredTokens({ access: data.access, refresh: data.refresh });
    const me = await refreshUser();
    return me || data.user;
  };

  const register = async (payload) => {
    return storeApi.registerCustomer(payload);
  };

  const logout = () => {
    setStoredTokens(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
