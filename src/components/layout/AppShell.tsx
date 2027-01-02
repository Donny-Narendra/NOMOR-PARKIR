import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Clock,
  LogOut,
  Menu,
  ParkingSquare,
  Printer,
  Settings,
  X,
} from 'lucide-react';
import {
  loadPrinterConfig,
  PRINTER_CONFIG_CHANGED_EVENT,
} from '../../lib/printer';
import {
  ensureBridgeConnected,
  shouldAutoConnectBridge,
  subscribeBridgeStatus,
  type BridgeConnectionState,
} from '../../services/hardwareBridgeClient';
import type {
  HardwareBridgeStatus,
  PrinterPrintMode,
  ShiftRecord,
  UserPublic,
} from '../../types/domain';
import { DISPENSER_CONFIG_CHANGED_EVENT } from '../../utils/dispenserConfig';
import { NetworkStatusBadge, type NetworkStatus } from '../NetworkStatusBadge';

export type NavSection = 'pos' | 'shifts' | 'reports' | 'settings';

interface AppShellProps {
  user: UserPublic;
  activeNav: NavSection;
  pageTitle: string;
  activeShift: ShiftRecord | null;
  isOfflineSession?: boolean;
  networkStatus: NetworkStatus;
  pendingSyncCount: number;
  retryCount?: number;
  syncError?: string | null;
  onManualSync: () => void;
  onSelectNav: (section: NavSection) => void;
  onOpenHardwareSettings?: () => void;
  onLogout: () => Promise<void>;
  children: React.ReactNode;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: readonly UserPublic['role'][];
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    id: 'pos',
    label: 'Pos Parkir',
    shortLabel: 'Pos',
    icon: ParkingSquare,
    roles: ['ADMIN', 'PENGAWAS', 'PETUGAS'],
  },
  {
    id: 'shifts',
    label: 'Manajemen Shift',
    shortLabel: 'Shift',
    icon: Clock,
    roles: ['ADMIN', 'PENGAWAS', 'PETUGAS'],
  },
  {
    id: 'reports',
    label: 'Dashboard Laporan',
    shortLabel: 'Laporan',
    icon: BarChart3,
    roles: ['ADMIN', 'PENGAWAS'],
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    shortLabel: 'Atur',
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

function getInactivePrinterModeLabel(mode: PrinterPrintMode): string {
  switch (mode) {
    case 'webusb':
      return 'WebUSB';
    case 'bluetooth':
      return 'Bluetooth BLE';
    case 'RAWBT':
      return 'RawBT Android';
    case 'browser_kiosk':
      return 'Browser Print';
    case 'HARDWARE_BRIDGE':
      return 'Hardware Bridge';
  }
}

function getPrinterTransportLabel(status: HardwareBridgeStatus | null): string {
  const rawMode = status?.printer?.mode?.trim().toLowerCase() ?? '';
  if (rawMode === 'usb') return 'USB';
  if (rawMode === 'lan') return 'LAN';
  if (rawMode === 'simulator' || rawMode === 'sim') return 'SIM';
  if (rawMode.length > 0) return rawMode.toUpperCase();
  return 'SIM';
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  activeNav,
  pageTitle,
  activeShift,
  isOfflineSession = false,
  networkStatus,
  pendingSyncCount,
  retryCount = 0,
  syncError = null,
  onManualSync,
  onSelectNav,
  onOpenHardwareSettings,
  onLogout,
  children,
}) => {
  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState<boolean>(false);
  const [isTabletDrawerOpen, setIsTabletDrawerOpen] = useState<boolean>(false);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [printerMode, setPrinterMode] = useState<PrinterPrintMode>(() => loadPrinterConfig().mode);
  const [isBridgeModeActive, setIsBridgeModeActive] = useState<boolean>(() =>
    shouldAutoConnectBridge()
  );
  const [bridgeWsState, setBridgeWsState] = useState<BridgeConnectionState>('disconnected');
  const [bridgeStatus, setBridgeStatus] = useState<HardwareBridgeStatus | null>(null);

  useEffect(() => {
    const syncHardwareMode = (): void => {
      setPrinterMode(loadPrinterConfig().mode);
      setIsBridgeModeActive(shouldAutoConnectBridge());
    };

    syncHardwareMode();
    window.addEventListener(PRINTER_CONFIG_CHANGED_EVENT, syncHardwareMode);
    window.addEventListener(DISPENSER_CONFIG_CHANGED_EVENT, syncHardwareMode);

    return () => {
      window.removeEventListener(PRINTER_CONFIG_CHANGED_EVENT, syncHardwareMode);
      window.removeEventListener(DISPENSER_CONFIG_CHANGED_EVENT, syncHardwareMode);
    };
  }, []);

  useEffect(() => {
    if (!isBridgeModeActive) {
      return;
    }

    const unsubscribe = subscribeBridgeStatus((nextState, nextStatus) => {
      setBridgeWsState(nextState);
      setBridgeStatus(nextStatus);
    });
    ensureBridgeConnected();

    return () => {
      unsubscribe();
    };
  }, [isBridgeModeActive]);

  const wsConnected = bridgeWsState === 'connected';
  const arduinoConnected = Boolean(bridgeStatus?.arduino?.connected);
  const printerModeLabel = getPrinterTransportLabel(bridgeStatus);

  const bridgeFullLabel = wsConnected
    ? arduinoConnected
      ? `Bridge Siap • [${printerModeLabel}] • Arduino OK`
      : 'Bridge Terhubung • Arduino Terputus'
    : 'Hardware Bridge Terputus';

  const bridgeShortLabel = wsConnected
    ? arduinoConnected
      ? 'Bridge OK'
      : 'Arduino Putus'
    : 'Bridge Putus';

  const bridgeBadgeClasses = wsConnected
    ? arduinoConnected
      ? 'bg-[#DCFCE7] text-[#14532D] border-[#16A34A]/40 hover:bg-[#BBF7D0]'
      : 'bg-[#FEF3C7] text-[#78350F] border-[#D97706]/40 hover:bg-[#FDE68A]'
    : 'bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]/40 hover:bg-[#FEE2E2]';

  const bridgeDotClass = wsConnected
    ? arduinoConnected
      ? 'bg-[#16A34A]'
      : 'bg-[#D97706]'
    : 'bg-[#DC2626]';

  const handleBridgeBadgeClick = (): void => {
    if (onOpenHardwareSettings) {
      onOpenHardwareSettings();
    } else {
      onSelectNav('settings');
    }
  };

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const handleLogoutClick = async (): Promise<void> => {
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleNavClick = (section: NavSection): void => {
    onSelectNav(section);
    setIsTabletDrawerOpen(false);
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] text-[#0F172A] flex overflow-x-hidden">
      {/* Sidebar Tablet (64px mini-sidebar) & Desktop (220px collapsible) */}
      <aside
        className={`hidden md:flex shrink-0 bg-[#FFFFFF] border-r border-[#E2E8F0] flex-col justify-between sticky top-0 h-screen transition-all duration-150 ${
          isDesktopCollapsed ? 'md:w-16 lg:w-[72px]' : 'md:w-16 lg:w-[220px]'
        }`}
      >
        <div>
          <div className="h-16 px-3 lg:px-4 flex items-center justify-between border-b border-[#E2E8F0]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center font-headline font-extrabold text-lg shrink-0">
                P
              </div>
              {!isDesktopCollapsed && (
                <span className="hidden lg:inline font-headline font-bold text-base tracking-tight text-[#0F172A] truncate">
                  NOMOR-PARKIR
                </span>
              )}
            </div>

            {/* Tablet drawer trigger */}
            <button
              type="button"
              onClick={() => setIsTabletDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-1.5 rounded-lg text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Desktop collapse toggle */}
            <button
              type="button"
              onClick={() => setIsDesktopCollapsed((prev) => !prev)}
              aria-label={isDesktopCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-2.5 lg:p-3 space-y-1.5" aria-label="Navigasi Utama">
            {visibleItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  title={item.label}
                  className={`w-full min-h-[44px] px-0 lg:px-3 rounded-lg flex items-center justify-center ${
                    isDesktopCollapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-start'
                  } gap-3 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  {!isDesktopCollapsed && (
                    <span className="hidden lg:inline truncate">{item.label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-2.5 lg:p-3 border-t border-[#E2E8F0]">
          {!isDesktopCollapsed ? (
            <>
              <div className="hidden lg:block px-2 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-xs font-semibold text-[#0F172A] truncate">Gerbang Utama A</p>
                <p className="text-[11px] font-mono-tabular text-[#475569] mt-0.5">ID: POS-01</p>
              </div>
              <div
                className="lg:hidden text-center text-[10px] font-mono-tabular font-semibold text-[#475569]"
                title="Gerbang Utama A • ID: POS-01"
              >
                POS-01
              </div>
            </>
          ) : (
            <div
              className="text-center text-[10px] font-mono-tabular font-semibold text-[#475569]"
              title="Gerbang Utama A • ID: POS-01"
            >
              POS-01
            </div>
          )}
        </div>
      </aside>

      {/* Tablet Slide-over Drawer (< lg) */}
      {isTabletDrawerOpen && (
        <div
          className="fixed inset-0 z-40 hidden md:flex lg:hidden bg-[#0F172A]/40"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
        >
          <div className="w-[240px] bg-[#FFFFFF] h-full border-r border-[#E2E8F0] flex flex-col justify-between">
            <div>
              <div className="h-16 px-4 flex items-center justify-between border-b border-[#E2E8F0]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center font-headline font-extrabold text-lg">
                    P
                  </div>
                  <span className="font-headline font-bold text-base text-[#0F172A]">
                    NOMOR-PARKIR
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsTabletDrawerOpen(false)}
                  aria-label="Tutup drawer"
                  className="p-2 rounded-lg text-[#475569] hover:bg-[#F8FAFC]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="p-3 space-y-1.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full min-h-[44px] px-3 rounded-lg flex items-center gap-3 text-sm font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="p-3 border-t border-[#E2E8F0]">
              <div className="px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <p className="text-xs font-semibold text-[#0F172A]">Gerbang Utama A</p>
                <p className="text-[11px] font-mono-tabular text-[#475569] mt-0.5">ID: POS-01</p>
              </div>
            </div>
          </div>
          <div className="flex-1" onClick={() => setIsTabletDrawerOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 shrink-0 bg-[#FFFFFF] border-b border-[#E2E8F0] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="md:hidden w-8 h-8 rounded-lg bg-[#2563EB] text-white flex items-center justify-center font-headline font-extrabold text-sm shrink-0">
              P
            </div>
            <h1 className="text-base sm:text-xl font-headline font-bold text-[#0F172A] tracking-tight truncate">
              {pageTitle}
            </h1>
            {activeShift ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EFF6FF] text-[#1E3A8A] border border-[#2563EB]/30 whitespace-nowrap shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
                {typeof activeShift.id === 'string'
                  ? 'Shift Offline'
                  : `Shift #${activeShift.id}`}{' '}
                • {user.full_name}
              </span>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#78350F] border border-[#D97706]/40 whitespace-nowrap shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#D97706]" />
                Belum Buka Shift
              </span>
            )}
            {isOfflineSession && (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#FEF3C7] text-[#78350F] border border-[#D97706]/40 whitespace-nowrap shrink-0">
                Sesi Offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <NetworkStatusBadge
              status={networkStatus}
              pendingCount={pendingSyncCount}
              retryCount={retryCount}
              errorMessage={syncError}
              onManualSync={onManualSync}
            />

            {isBridgeModeActive ? (
              <button
                type="button"
                onClick={handleBridgeBadgeClick}
                title={`${bridgeFullLabel} — klik untuk buka Pengaturan`}
                aria-label={`${bridgeFullLabel} — klik untuk buka Pengaturan`}
                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[44px] px-2 sm:px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors shrink-0 ${bridgeBadgeClasses}`}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${bridgeDotClass}`} />
                <Printer className="w-3.5 h-3.5 sm:hidden shrink-0" />
                <span className="hidden sm:inline lg:hidden">{bridgeShortLabel}</span>
                <span className="hidden lg:inline">{bridgeFullLabel}</span>
              </button>
            ) : (
              <div className="hidden lg:inline-flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] whitespace-nowrap">
                <Printer className="w-4 h-4 text-[#2563EB]" />
                <span>{getInactivePrinterModeLabel(printerMode)}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pl-2 border-l border-[#E2E8F0]">
              <div className="hidden sm:flex w-9 h-9 rounded-full bg-[#2563EB] text-white items-center justify-center font-headline font-bold text-xs shrink-0">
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
                aria-label="Keluar dari Sistem"
                className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#FEF2F2] hover:border-[#DC2626]/40 hover:text-[#DC2626] text-[#475569] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 pb-20 md:pb-6">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Navigasi Mobile"
        className="fixed bottom-0 inset-x-0 z-30 h-16 md:hidden bg-[#FFFFFF] border-t border-[#E2E8F0] flex items-stretch"
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`flex-1 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                isActive ? 'text-[#2563EB]' : 'text-[#475569]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
