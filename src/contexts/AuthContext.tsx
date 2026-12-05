import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { offlineDb } from '../db/offlineDb';
import {
  api,
  ApiClientError,
  SESSION_REPLACED_CODE,
  SESSION_REPLACED_EVENT,
} from '../lib/api';
import {
  clearOfflineSession,
  loadValidOfflineSession,
  saveOfflineSession,
  saveOfflineUserCredential,
  toUserPublic,
  verifyOfflineLogin,
} from '../lib/offlineAuth';
import { refreshVehiclesCacheFromApi } from '../lib/vehicleCache';
import type { LoginPayload, UserPublic } from '../types/domain';

const SESSION_REPLACED_BANNER_TEXT =
  'Sesi berakhir karena akun ini digunakan di perangkat lain. Login ulang untuk melanjutkan.';

interface AuthContextValue {
  user: UserPublic | null;
  isLoading: boolean;
  isOfflineSession: boolean;
  needsReauth: boolean;
  sessionReplacedMessage: string | null;
  clearSessionReplacedMessage: () => void;
  login: (payload: LoginPayload) => Promise<UserPublic>;
  reauthenticate: (password: string) => Promise<void>;
  requireReauth: () => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isOfflineSession, setIsOfflineSession] = useState<boolean>(false);
  const [needsReauth, setNeedsReauth] = useState<boolean>(false);
  const [sessionReplacedMessage, setSessionReplacedMessage] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const clearSessionReplacedMessage = useCallback((): void => {
    setSessionReplacedMessage(null);
  }, []);

  useEffect(() => {
    const handleOnline = (): void => setIsOnline(true);
    const handleOffline = (): void => setIsOnline(false);
    const handleSessionReplaced = (): void => {
      void clearOfflineSession();
      setUser(null);
      setIsOfflineSession(false);
      setNeedsReauth(false);
      setSessionReplacedMessage(SESSION_REPLACED_BANNER_TEXT);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(SESSION_REPLACED_EVENT, handleSessionReplaced);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(SESSION_REPLACED_EVENT, handleSessionReplaced);
    };
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      if (!navigator.onLine) {
        const cached = await loadValidOfflineSession();
        if (cached) {
          setUser(toUserPublic(cached));
          setIsOfflineSession(true);
          setNeedsReauth(false);
        } else {
          setUser(null);
          setIsOfflineSession(false);
          setNeedsReauth(false);
        }
        return;
      }

      const data = await api.auth.me();
      setUser(data.user);
      setIsOfflineSession(false);
      setNeedsReauth(false);
      await saveOfflineSession(data.user, 'online');

      const cachedVehicleCount = await offlineDb.cached_vehicles.count();
      if (cachedVehicleCount === 0) {
        try {
          await refreshVehiclesCacheFromApi();
        } catch {
          // Non-blocking: PosWorkspacePage tetap punya fallback jika cache kosong
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 && err.code === SESSION_REPLACED_CODE) {
          await clearOfflineSession();
          setUser(null);
          setIsOfflineSession(false);
          setNeedsReauth(false);
          setSessionReplacedMessage(SESSION_REPLACED_BANNER_TEXT);
          return;
        }
        const cached = await loadValidOfflineSession();
        if (cached && cached.auth_mode === 'offline') {
          setUser(toUserPublic(cached));
          setIsOfflineSession(true);
          setNeedsReauth(true);
        } else {
          await clearOfflineSession();
          setUser(null);
          setIsOfflineSession(false);
          setNeedsReauth(false);
        }
      } else {
        const cached = await loadValidOfflineSession();
        if (cached) {
          setUser(toUserPublic(cached));
          setIsOfflineSession(true);
          setNeedsReauth(false);
        } else {
          setUser(null);
          setIsOfflineSession(false);
          setNeedsReauth(false);
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!isOnline || !isOfflineSession || userId === null) {
      return;
    }

    let cancelled = false;
    const checkOnlineJwtSession = async (): Promise<void> => {
      try {
        const data = await api.auth.me();
        if (cancelled) return;
        if (data.user.id === userId) {
          await saveOfflineSession(data.user, 'online');
          setUser(data.user);
          setIsOfflineSession(false);
          setNeedsReauth(false);
        } else {
          setNeedsReauth(true);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiClientError) {
          setNeedsReauth(true);
        }
      }
    };

    void checkOnlineJwtSession();
    return () => {
      cancelled = true;
    };
  }, [isOnline, isOfflineSession, userId]);

  const login = useCallback(async (payload: LoginPayload): Promise<UserPublic> => {
    const attemptOfflineLogin = async (): Promise<UserPublic> => {
      const offlineUser = await verifyOfflineLogin(payload.username, payload.password);
      if (!offlineUser) {
        throw new Error(
          'Mode Offline: Username atau password salah, atau akun ini belum pernah login secara online di perangkat ini.'
        );
      }
      await saveOfflineSession(offlineUser, 'offline');
      setUser(offlineUser);
      setIsOfflineSession(true);
      setNeedsReauth(navigator.onLine);
      setSessionReplacedMessage(null);
      return offlineUser;
    };

    if (!navigator.onLine) {
      return attemptOfflineLogin();
    }

    try {
      const data = await api.auth.login(payload);
      await saveOfflineSession(data.user, 'online');
      await saveOfflineUserCredential(data.user, payload.password);
      try {
        await refreshVehiclesCacheFromApi();
      } catch {
        // Non-blocking: login tetap lanjut meskipun prefetch master tarif gagal sementara
      }
      setUser(data.user);
      setIsOfflineSession(false);
      setNeedsReauth(false);
      setSessionReplacedMessage(null);
      return data.user;
    } catch (err) {
      if (err instanceof ApiClientError) {
        throw err;
      }
      return attemptOfflineLogin();
    }
  }, []);

  const reauthenticate = useCallback(
    async (password: string): Promise<void> => {
      if (!user) {
        throw new Error('Tidak ada sesi aktif untuk diautentikasi ulang.');
      }
      const data = await api.auth.login({ username: user.username, password });
      await saveOfflineSession(data.user, 'online');
      await saveOfflineUserCredential(data.user, password);
      try {
        await refreshVehiclesCacheFromApi();
      } catch {
        // Non-blocking
      }
      setUser(data.user);
      setIsOfflineSession(false);
      setNeedsReauth(false);
    },
    [user]
  );

  const requireReauth = useCallback((): void => {
    setNeedsReauth(true);
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      if (navigator.onLine) {
        await api.auth.logout();
      }
    } catch {
      // Ignore network errors while clearing session offline
    } finally {
      await clearOfflineSession();
      setUser(null);
      setIsOfflineSession(false);
      setNeedsReauth(false);
      setSessionReplacedMessage(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isOfflineSession,
        needsReauth,
        sessionReplacedMessage,
        clearSessionReplacedMessage,
        login,
        reauthenticate,
        requireReauth,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}
