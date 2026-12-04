import React, { useState } from 'react';
import {
  BarChart3,
  Clock,
  LogOut,
  Menu,
  ParkingSquare,
  Printer,
  Settings,
} from 'lucide-react';
import type { ShiftRecord, UserPublic } from '../../types/domain';
import { NetworkStatusBadge, type NetworkStatus } from '../NetworkStatusBadge';

export type NavSection = 'pos' | 'shifts' | 'reports' | 'settings';

interface AppShellProps {
  user: UserPublic;
  activeNav: NavSection;
  pageTitle: string;
  activeShift: ShiftRecord | null;
  networkStatus: NetworkStatus;
  pendingSyncCount: number;
  onManualSync: () => void;
  onSelectNav: (section: NavSection) => void;
  onLogout: () => Promise<void>;
  children: React.ReactNode;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: readonly UserPublic['role'][];
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    id: 'pos',
    label: 'Pos Parkir',
    icon: ParkingSquare,
    roles: ['ADMIN', 'PENGAWAS', 'PETUGAS'],
  },
  {
    id: 'shifts',
    label: 'Manajemen Shift',
    icon: Clock,
    roles: ['ADMIN', 'PENGAWAS', 'PETUGAS'],
  },
  {
    id: 'reports',
    label: 'Dashboard Laporan',
    icon: BarChart3,
    roles: ['ADMIN', 'PENGAWAS'],
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    icon: Settings,
    roles: ['ADMIN', 'PENGAWAS', 'PETUGAS'],
  },
];

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return 'NP';
  if (parts.length === 1) return (parts[0] ?? 'NP').slice(0, 2).toUpperCase();
  const first = parts[0]?.[0] ?? '';
  const second = parts[1]?.[0] ?? '';
  return `${first}${second}`.toUpperCase();
}

function getRoleLabel(role: UserPublic['role']): string {
  switch (role) {
    case 'ADMIN':
      return 'Administrator';
    case 'PENGAWAS':
      return 'Pengawas Pos';
    case 'PETUGAS':
      return 'Petugas Pos';
  }
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  activeNav,
  pageTitle,
  activeShift,
  networkStatus,
  pendingSyncCount,
  onManualSync,
  onSelectNav,
  onLogout,
  children,
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const handleLogoutClick = async (): Promise<void> => {
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex">
      {/* Sidebar Kiri (220px / 72px collapsible) */}
      <aside
        className={`${
          isCollapsed ? 'w-[72px]' : 'w-[220px]'
        } shrink-0 bg-[#FFFFFF] border-r border-[#E2E8F0] flex flex-col justify-between sticky top-0 h-screen transition-all duration-150`}
      >
        <div>
          <div className="h-16 px-4 flex items-center justify-between border-b border-[#E2E8F0]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center font-headline font-extrabold text-lg shrink-0">
                P
              </div>
              {!isCollapsed && (
                <span className="font-headline font-bold text-base tracking-tight text-[#0F172A] truncate">
                  NOMOR-PARKIR
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsCollapsed((prev) => !prev)}
              aria-label={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
              className="p-1.5 rounded-lg text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1.5" aria-label="Navigasi Utama">
            {visibleItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  title={isCollapsed ? item.label : undefined}
                  className={`w-full min-h-[44px] px-3 rounded-lg flex items-center gap-3 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  } ${isCollapsed ? 'justify-center px-0' : ''}`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-[#E2E8F0]">
          {!isCollapsed ? (
            <div className="px-2 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
              <p className="text-xs font-semibold text-[#0F172A] truncate">Gerbang Utama A</p>
              <p className="text-[11px] font-mono-tabular text-[#475569] mt-0.5">ID: POS-01</p>
            </div>
          ) : (
            <div
              className="text-center text-[11px] font-mono-tabular font-semibold text-[#475569]"
              title="Gerbang Utama A • ID: POS-01"
            >
              POS-01
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 shrink-0 bg-[#FFFFFF] border-b border-[#E2E8F0] px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-xl font-headline font-bold text-[#0F172A] tracking-tight truncate">
              {pageTitle}
            </h1>
            {activeShift ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EFF6FF] text-[#1E3A8A] border border-[#2563EB]/30 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
                Shift #{activeShift.id} • {user.full_name}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#78350F] border border-[#D97706]/40 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-[#D97706]" />
                Belum Buka Shift
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <NetworkStatusBadge
              status={networkStatus}
              pendingCount={pendingSyncCount}
              onManualSync={onManualSync}
            />

            <div className="hidden lg:inline-flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] whitespace-nowrap">
              <Printer className="w-4 h-4 text-[#2563EB]" />
              <span>Printer USB Siap</span>
            </div>

            <div className="flex items-center gap-2 pl-2 border-l border-[#E2E8F0]">
              <div className="w-9 h-9 rounded-full bg-[#2563EB] text-white flex items-center justify-center font-headline font-bold text-xs shrink-0">
                {getInitials(user.full_name)}
              </div>
              <div className="hidden xl:block text-left mr-1">
                <div className="text-xs font-semibold text-[#0F172A] leading-tight">
                  {user.full_name}
                </div>
                <div className="text-[11px] text-[#475569] leading-tight">
                  {getRoleLabel(user.role)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogoutClick()}
                disabled={isLoggingOut}
                title="Keluar dari Sistem"
                className="min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#FEF2F2] hover:border-[#DC2626]/40 hover:text-[#DC2626] text-[#475569] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
};
