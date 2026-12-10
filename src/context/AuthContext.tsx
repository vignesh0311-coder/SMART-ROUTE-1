import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthUser } from '../../shared/types';
import { apiRequest } from '../lib/api';

interface AuthContextValue {
  user: AuthUser | null;
  needsSetup: boolean;
  demoMode: boolean;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const [setup, session] = await Promise.all([
        apiRequest<{ needsSetup: boolean; demoMode: boolean }>('/api/setup/status'),
        apiRequest<{ user: AuthUser | null }>('/api/auth/session'),
      ]);
      setNeedsSetup(setup.needsSetup);
      setDemoMode(setup.demoMode);
      setUser(session.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, needsSetup, demoMode, loading, refreshAuth, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
