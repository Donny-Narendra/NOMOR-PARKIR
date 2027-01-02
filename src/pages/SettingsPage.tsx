import React, { useEffect, useState } from 'react';
import type { DispenserDeviceConfig, UserRole } from '../types/domain';
import { DispenserConfigTab } from '../components/settings/DispenserConfigTab';
import { PrinterConfigTab } from '../components/settings/PrinterConfigTab';
import { ResetTransactionsCard } from '../components/settings/ResetTransactionsCard';
import { UsersTab } from '../components/settings/UsersTab';
import { VehicleRatesTab } from '../components/settings/VehicleRatesTab';

export type SettingsTab = 'vehicles' | 'users' | 'printer' | 'dispenser';

interface SettingsPageProps {
  userRole: UserRole;
  initialTab?: SettingsTab;
  onDispenserConfigChanged?: (config: DispenserDeviceConfig) => void;
  onOpenDispenserKiosk?: () => void;
  onTransactionsReset?: () => void;
}

const TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: 'vehicles', label: 'Master Tarif Kendaraan' },
  { id: 'users', label: 'Manajemen Pengguna' },
  { id: 'printer', label: 'Konfigurasi Printer Thermal' },
  { id: 'dispenser', label: 'Mode Dispenser & Perangkat' },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  userRole,
  initialTab,
  onDispenserConfigChanged,
  onOpenDispenserKiosk,
  onTransactionsReset,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab ?? 'vehicles');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  return (
    <div className="max-w-6xl min-w-0 space-y-6">
      {/* 4 Tab Navigasi Horizontal sesuai desain Stitch */}
      <div className="border-b border-[#E2E8F0] bg-[#FFFFFF] px-2 sm:px-4 rounded-t-lg border-x border-t min-w-0">
        <nav
          className="flex gap-2 overflow-x-auto whitespace-nowrap"
          aria-label="Tab Pengaturan Sistem"
        >
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[48px] px-4 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                  isActive
                    ? 'border-[#2563EB] text-[#2563EB]'
                    : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === 'vehicles' && <VehicleRatesTab userRole={userRole} />}
      {activeTab === 'users' && <UsersTab currentUserRole={userRole} />}
      {activeTab === 'printer' && <PrinterConfigTab />}
      {activeTab === 'dispenser' && (
        <DispenserConfigTab
          userRole={userRole}
          onConfigSaved={onDispenserConfigChanged}
          onOpenDispenserKiosk={onOpenDispenserKiosk}
          onOpenPrinterTab={() => setActiveTab('printer')}
        />
      )}

      {userRole === 'ADMIN' && (
        <ResetTransactionsCard onTransactionsReset={onTransactionsReset} />
      )}
    </div>
  );
};
