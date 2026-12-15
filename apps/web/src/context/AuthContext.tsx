import React, { createContext, useContext, useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionData, User } from '@/types/auth';
import { authApi } from '@/features/auth/api';
import { setCsrfToken, setUnauthenticatedHandler } from '@/lib/api';

interface AuthContextType {
  session: SessionData | null;
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  refreshSession: () => Promise<SessionData>;
  login: (username: string, password: string, code?: string) => Promise<SessionData>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const client = useQueryClient();
  const [session, setSession] = useState<SessionData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const clearWorkspace = useCallback(() => {
    client.clear();
    setCsrfToken(null);
    setSession(null);
  }, [client]);

  const refreshSession = useCallback(async (): Promise<SessionData> => {
    try {
      const data = await authApi.getSession();
      setSession(data);
      if (data.csrfToken) {
        setCsrfToken(data.csrfToken);
      }
      return data;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Wire 401 handler: when any API call gets 401, redirect to login
    setUnauthenticatedHandler(() => {
      clearWorkspace();
      // Use replace to avoid back-button loop. Keep the page the user was on, so signing in again returns there.
      // Several requests can fail at once; once on the login page, stay there so the remembered page is not lost.
      const here = window.location.pathname + window.location.search;
      if (window.location.pathname.startsWith('/login')) return;
      window.location.replace(here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`);
    });

    refreshSession().catch(() => {
      setIsLoading(false);
    });
    return () => setUnauthenticatedHandler(null);
  }, [clearWorkspace, refreshSession]);

  const login = async (username: string, password: string, code?: string): Promise<SessionData> => {
    // If we don't have a session/CSRF token yet, bootstrap it first
    if (!session?.csrfToken) {
      await refreshSession();
    }
    const data = await authApi.login(username, password, code);
    clearWorkspace();
    setSession(data);
    if (data.csrfToken) {
      setCsrfToken(data.csrfToken);
    }
    return data;
  };

  const logout = async (): Promise<void> => {
    try {
      await authApi.logout();
    } catch (error) {
      await refreshSession();
      throw error;
    }
    clearWorkspace();
    await refreshSession();
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        isLoading,
        isAuthenticated: !!session?.authenticated,
        refreshSession,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
