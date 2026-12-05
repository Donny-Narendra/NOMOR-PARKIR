import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Eye, EyeOff, Lock, ParkingSquare, User, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { offlineDb } from '../db/offlineDb';

export const LoginPage: React.FC = () => {
  const { login, sessionReplacedMessage } = useAuth();
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingQueueCount, setPendingQueueCount] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = (): void => setIsOnline(true);
    const handleOffline = (): void => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void offlineDb.sync_queue
      .count()
      .then((count) => {
        if (!cancelled) {
          setPendingQueueCount(count);
        }
      })
      .catch(() => {
        // Ignore IndexedDB read errors on login screen
      });
    return () => {
      cancelled = true;
    };
  }, [sessionReplacedMessage]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setErrorMessage('Username dan password wajib diisi.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login({ username: trimmedUsername, password });
    } catch (err) {
      if (err instanceof Error && err.message) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Gagal terhubung ke server pos parkir. Periksa koneksi.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-geometric-subtle font-sans text-[#0F172A] flex items-center justify-center py-6 antialiased">
      <main className="w-full max-w-[420px] mx-4">
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-6 sm:p-8 shadow-sm">
          {/* Header Card */}
          <div className="flex flex-col items-center text-center mb-8">
            <div className="w-12 h-12 rounded-lg bg-[#2563EB] text-white flex items-center justify-center mb-4">
              <ParkingSquare className="w-7 h-7" />
            </div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-[#0F172A]">
              NOMOR-PARKIR
            </h1>
            <p className="text-sm text-[#475569] mt-1">Sistem Manajemen Parkir Wisata</p>
          </div>

          {!isOnline && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F] text-xs font-semibold flex items-start gap-2.5"
            >
              <WifiOff className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
              <span>
                Mode Offline Aktif — Login diverifikasi menggunakan data lokal untuk akun yang pernah
                masuk di perangkat ini.
              </span>
            </div>
          )}

          {sessionReplacedMessage && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F] text-sm font-medium flex items-start gap-2.5"
            >
              <AlertTriangle className="w-5 h-5 shrink-0 text-[#D97706] mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-bold leading-snug">{sessionReplacedMessage}</p>
                {pendingQueueCount > 0 && (
                  <p className="text-xs text-[#92400E] leading-relaxed">
                    {pendingQueueCount} transaksi offline tetap tersimpan aman di perangkat dan akan
                    disinkronkan setelah login ulang.
                  </p>
                )}
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B] text-sm font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 shrink-0 text-[#DC2626] mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form className="space-y-5" onSubmit={(e) => void handleSubmit(e)} noValidate>
            <div>
              <label
                htmlFor="login-username"
                className="block text-sm font-semibold text-[#0F172A] mb-1.5"
              >
                Username
              </label>
              <div className="relative">
                <User className="w-5 h-5 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username petugas"
                  className="w-full min-h-[48px] pl-11 pr-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] text-base font-medium placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-semibold text-[#0F172A] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-5 h-5 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  className="w-full min-h-[48px] pl-11 pr-12 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] text-base font-medium placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-md flex items-center justify-center text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[48px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-headline font-bold text-base transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Memproses...' : 'Masuk ke Sistem'}
            </button>
          </form>

          {/* Footer Card */}
          <div className="mt-7 pt-5 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#475569]">
            <div className="inline-flex items-center gap-2 font-medium">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isOnline ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                }`}
              />
              <span>{isOnline ? 'Mode Offline-Ready Aktif' : 'Offline • Verifikasi Lokal'}</span>
            </div>
            <span className="font-mono-tabular font-semibold text-[#0F172A]">v1.0</span>
          </div>
        </div>
      </main>
    </div>
  );
};
