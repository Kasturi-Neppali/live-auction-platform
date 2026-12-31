import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, onSessionRefreshed, refreshSession, setAccessToken, type SessionResponse } from '@/lib/api';
import type { User } from '@/lib/types';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthState {
  user: User | null;
  status: Status;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthCtx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const qc = useQueryClient();

  const adopt = useCallback((s: SessionResponse | null) => {
    setAccessToken(s?.accessToken ?? null);
    setUser(s?.user ?? null);
    setStatus(s ? 'authenticated' : 'anonymous');
  }, []);

  // Restore the session from the httpOnly refresh cookie on load.
  useEffect(() => {
    onSessionRefreshed((s) => {
      setUser(s?.user ?? null);
      setStatus(s ? 'authenticated' : 'anonymous');
    });
    void refreshSession().then(adopt);
  }, [adopt]);

  // Refresh shortly before the access token expires.
  useEffect(() => {
    if (status !== 'authenticated') return;
    const t = setInterval(() => void refreshSession(), 12 * 60 * 1000);
    return () => clearInterval(t);
  }, [status]);

  const login = useCallback(
    async (email: string, password: string) => {
      const s = await api<SessionResponse>('/auth/login', { method: 'POST', body: { email, password } });
      adopt(s);
      qc.clear();
      return s.user;
    },
    [adopt, qc],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const s = await api<SessionResponse>('/auth/register', { method: 'POST', body: { name, email, password } });
      adopt(s);
      qc.clear();
      return s.user;
    },
    [adopt, qc],
  );

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    adopt(null);
    qc.clear();
  }, [adopt, qc]);

  const value = useMemo(() => ({ user, status, login, register, logout }), [user, status, login, register, logout]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
