import React from 'react';

export type NetworkStatus = 'online' | 'offline' | 'syncing';

export interface NetworkStatusBadgeProps {
  status: NetworkStatus;
  pendingCount?: number; // Jumlah antrean transaksi di IndexedDB
  onManualSync?: () => void; // Trigger opsional saat klik di mode offline/pending
}

interface StatusVisualConfig {
  label: string;
  containerClass: string;
  dotClass: string;
  ariaLabel: string;
}

const STATUS_CONFIG: Record<NetworkStatus, StatusVisualConfig> = {
  online: {
    label: 'Online • Tersinkronisasi',
    containerClass:
      'bg-[#DCFCE7] text-[#14532D] border-[#16A34A]/50',
    dotClass: 'bg-[#16A34A]',
    ariaLabel: 'Status jaringan: Online dan tersinkronisasi',
  },
  offline: {
    label: 'Offline',
    containerClass:
      'bg-[#FEF3C7] text-[#78350F] border-[#D97706]/60',
    dotClass: 'bg-[#D97706]',
    ariaLabel: 'Status jaringan: Offline',
  },
  syncing: {
    label: 'Menyinkronkan',
    containerClass:
      'bg-[#DBEAFE] text-[#1E3A8A] border-[#2563EB]/50',
    dotClass: 'bg-[#2563EB]',
    ariaLabel: 'Status jaringan: Sedang menyinkronkan data',
  },
};

/**
 * High-contrast network status pill for the NOMOR-PARKIR Top Header Bar.
 * Isolated from data fetching so it can bind directly to an IndexedDB (Dexie.js) sync queue.
 */
export const NetworkStatusBadge: React.FC<NetworkStatusBadgeProps> = ({
  status,
  pendingCount = 0,
  onManualSync,
}) => {
  const safePendingCount = Math.max(0, Math.floor(pendingCount));
  const config = STATUS_CONFIG[status];
  const hasPending = safePendingCount > 0;
  const isInteractive = Boolean(onManualSync) && (status === 'offline' || hasPending);

  const renderLabel = (): React.ReactNode => {
    if (status === 'online' && !hasPending) {
      return (
        <span className="inline-flex items-center">
          <span>Online</span>
          <span className="hidden sm:inline">&nbsp;• Tersinkronisasi</span>
        </span>
      );
    }

    if (status === 'online' && hasPending) {
      return (
        <span className="inline-flex items-center gap-1 sm:gap-1.5">
          <span>Online •</span>
          <span className="font-mono tabular-nums font-bold">{safePendingCount}</span>
          <span className="hidden sm:inline">Antrean</span>
        </span>
      );
    }

    if (status === 'offline') {
      return (
        <span className="inline-flex items-center gap-1 sm:gap-1.5">
          <span>{config.label}</span>
          {hasPending && (
            <>
              <span>•</span>
              <span className="font-mono tabular-nums font-bold">{safePendingCount}</span>
              <span className="hidden sm:inline">Antrean</span>
            </>
          )}
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1 sm:gap-1.5">
        <span className="sm:hidden">Sync</span>
        <span className="hidden sm:inline">{config.label}</span>
        {hasPending && (
          <>
            <span>•</span>
            <span className="font-mono tabular-nums font-bold">{safePendingCount}</span>
            <span className="hidden sm:inline">Antrean</span>
          </>
        )}
      </span>
    );
  };

  const indicatorElement =
    status === 'syncing' ? (
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2563EB]"
        fill="none"
        viewBox="0 0 24 24"
      >
        <circle
          className="opacity-25"
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="3"
        />
        <path
          className="opacity-90"
          d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
          fill="currentColor"
        />
      </svg>
    ) : (
      <span
        aria-hidden="true"
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${config.dotClass} ${
          status === 'online' ? 'animate-pulse' : ''
        }`}
      />
    );

  const baseClassName = [
    'inline-flex items-center justify-center gap-1.5 sm:gap-2',
    'min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full border',
    'text-xs font-semibold tracking-tight whitespace-nowrap shrink-0',
    'select-none transition-colors duration-150',
    config.containerClass,
  ].join(' ');

  const computedAriaLabel = hasPending
    ? `${config.ariaLabel}, ${safePendingCount} transaksi dalam antrean`
    : config.ariaLabel;

  if (isInteractive && onManualSync) {
    return (
      <button
        type="button"
        onClick={onManualSync}
        aria-label={`${computedAriaLabel}. Klik untuk sinkronisasi manual`}
        title="Klik untuk mencoba sinkronisasi manual"
        className={`${baseClassName} cursor-pointer hover:brightness-95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2`}
      >
        {indicatorElement}
        {renderLabel()}
      </button>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={computedAriaLabel}
      className={baseClassName}
    >
      {indicatorElement}
      {renderLabel()}
    </div>
  );
};

export default NetworkStatusBadge;
