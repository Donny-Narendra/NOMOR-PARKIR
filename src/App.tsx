import React, { useCallback, useEffect, useState } from 'react';
import { AppShell, type NavSection } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { useOfflineSync } from './hooks/useOfflineSync';
import { api } from './lib/api';
import { LoginPage } from './pages/LoginPage';
import { PosWorkspacePage } from './pages/PosWorkspacePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ShiftsPage } from './pages/ShiftsPage';
import type { ShiftRecord } from './types/domain';

function getPageTitle(section: NavSection): string {
  switch (section) {
    case 'pos':
      return 'Pos Parkir Utama';
    case 'shifts':
      return 'Manajemen Shift & Rekonsiliasi';
    case 'reports':
      return 'Dashboard & Laporan Keuangan';
    case 'settings':
      return 'Pengaturan Sistem';
  }
}

const AuthenticatedWorkspace: React.FC = () => {
  const { user, isLoading, logout } = useAuth();
  const [activeNav, setActiveNav] = useState<NavSection>('pos');
  const [activeShift, setActiveShift] = useState<ShiftRecord | null>(null);

  const offlineSync = useOfflineSync({
    enabled: Boolean(user),
    onActiveShiftSynced: useCallback((syncedShift: ShiftRecord | null) => {
      if (syncedShift) {
        setActiveShift(syncedShift);
      }
    }, []),
  });

  const syncActiveShift = useCallback(async () => {
    if (!user) {
      setActiveShift(null);
      return;
    }
    try {
      const data = await api.shifts.list();
      setActiveShift(data.activeShift);
    } catch {
      // Keep last known activeShift if temporarily offline
    }
  }, [user]);

  useEffect(() => {
    void syncActiveShift();
  }, [syncActiveShift]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm font-semibold text-[#475569]">
        Memuat sesi NOMOR-PARKIR...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <AppShell
      user={user}
      activeNav={activeNav}
      pageTitle={getPageTitle(activeNav)}
      activeShift={activeShift}
      networkStatus={offlineSync.status}
      pendingSyncCount={offlineSync.pendingCount}
      onManualSync={() => void offlineSync.syncNow()}
      onSelectNav={setActiveNav}
      onLogout={logout}
    >
      {activeNav === 'pos' && (
        <PosWorkspacePage
          activeShift={activeShift}
          isOnline={offlineSync.isOnline}
          lastSyncAt={offlineSync.lastSyncAt}
          onQueueChanged={offlineSync.refreshQueueCount}
          onActiveShiftChange={setActiveShift}
          onGoToShifts={() => setActiveNav('shifts')}
        />
      )}
      {activeNav === 'shifts' && (
        <ShiftsPage user={user} onActiveShiftChange={setActiveShift} />
      )}
      {activeNav === 'settings' && <SettingsPage userRole={user.role} />}
      {activeNav === 'reports' && <ReportsPage userRole={user.role} />}
    </AppShell>
  );
};

export function App(): React.ReactElement {
  return (
    <AuthProvider>
      <AuthenticatedWorkspace />
    </AuthProvider>
  );
}

export default App;
