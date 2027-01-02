export type UserRole = 'ADMIN' | 'PENGAWAS' | 'PETUGAS';

export interface UserPublic {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
}

export interface VehicleType {
  id: number;
  name: string;
  flat_rate: number;
  shortcut_key: string;
  is_active: number;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface CreateVehiclePayload {
  name: string;
  flat_rate: number;
  shortcut_key: string;
  is_active?: number;
}

export interface UpdateVehiclePayload {
  name: string;
  flat_rate: number;
  shortcut_key: string;
  is_active: number;
}

export interface CreateUserPayload {
  username: string;
  password: string;
  full_name: string;
  role: UserRole;
  is_active?: number;
}

export interface UpdateUserPayload {
  full_name: string;
  role: UserRole;
  is_active: number;
  password?: string;
}

export type ShiftStatus = 'OPEN' | 'CLOSED' | 'VERIFIED';
export type ShiftId = number | string;

export interface ShiftRecord {
  id: ShiftId;
  user_id: number;
  user_full_name: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number;
  actual_cash: number | null;
  expected_qris: number;
  vip_count: number;
  status: ShiftStatus;
  verified_by: number | null;
  verified_by_name: string | null;
  notes: string | null;
  cancelled_count?: number;
  pending_review_count?: number;
}

export interface OpenShiftPayload {
  opening_cash: number;
}

export interface CloseShiftPayload {
  actual_cash: number;
  notes?: string;
}

export type ParkingStatus = 'PARKED' | 'COMPLETED' | 'CANCELLED';
export type PaymentMethod = 'CASH' | 'QRIS' | 'VIP';
export type EntrySource = 'STAFF' | 'DISPENSER';
export type DeviceOperationalMode = 'STAFF' | 'DISPENSER' | 'AUTO_GATE_BRIDGE';
export type DispenserLaneMode = 'OPTION_A_GENERAL' | 'OPTION_B_LOCKED';
export type TicketBarcodeMode = 'qr' | 'code128' | 'both';

export interface DispenserDeviceConfig {
  deviceMode: DeviceOperationalMode;
  laneMode: DispenserLaneMode;
  lockedVehicleTypeId: number | null;
  cooldownSeconds: number;
  audioEnabled: boolean;
  darkIdleMode: boolean;
  paperRollCapacity: number;
  paperRollUsed: number;
  autoUseBridgePrinter: boolean;
  autoPrintAndOpenEntry: boolean;
  autoOpenExitGate: boolean;
  backgroundEntryNotify: boolean;
  autoGateCooldownSeconds: number;
}

export interface AppSettingsResponse {
  lost_ticket_fine: number;
}

export interface UpdateAppSettingsPayload {
  lost_ticket_fine: number;
}

export interface ResetTransactionsPayload {
  confirmation_text: string;
}

export interface ResetTransactionsResponse {
  success: true;
  deleted: {
    parking_transactions: number;
    exception_audit_logs: number;
    monthly_summaries: number;
    shifts: number;
  };
}

export interface ParkingTransaction {
  id: string;
  ticket_number: string;
  plate_number: string | null;
  vehicle_type_id: number | null;
  vehicle_name: string | null;
  flat_rate: number;
  shortcut_key: string | null;
  entry_source?: EntrySource;
  entry_time: string;
  exit_time: string | null;
  entry_shift_id: ShiftId;
  exit_shift_id: ShiftId | null;
  status: ParkingStatus;
  payment_method: PaymentMethod | null;
  amount: number;
  is_vip: number;
  vip_reason: string | null;
  cancel_reason?: string | null;
  cancelled_by?: number | null;
  cancelled_at?: string | null;
  reprint_count?: number;
  billing_month: string;
  created_at: string;
}

export interface ParkingEntryPayload {
  id?: string;
  entry_source?: EntrySource;
  plate_number?: string | null;
  vehicle_type_id?: number | null;
  device_prefix?: string;
  ticket_number?: string;
  entry_time?: string;
}

export interface ParkingExitPayload {
  transaction_id: string;
  payment_method: PaymentMethod;
  vip_reason?: string;
  vehicle_type_id?: number;
  downgrade_reason?: string;
}

export interface ReprintParkingPayload {
  transaction_id: string;
}

export interface ReprintParkingResponse {
  ok: boolean;
  transaction_id: string;
  updated: boolean;
}

export type PrinterPrintMode =
  | 'webusb'
  | 'bluetooth'
  | 'browser_kiosk'
  | 'RAWBT'
  | 'HARDWARE_BRIDGE';
export type PrinterPaperWidth = '58mm' | '80mm';

export interface ThermalPrinterConfig {
  mode: PrinterPrintMode;
  paperWidth: PrinterPaperWidth;
  venueName: string;
  footerMessage: string;
  bridgeUrl?: string;
  barcodeMode?: TicketBarcodeMode;
}

export type SyncOperationType =
  | 'SHIFT_OPEN'
  | 'PARKING_ENTRY'
  | 'PARKING_EXIT'
  | 'CANCEL'
  | 'OFFLINE_CLAIM'
  | 'GATE_OVERRIDE';

export interface ShiftOpenSyncPayload {
  client_shift_id: string;
  opening_cash: number;
  opened_at: string;
}

export interface ParkingEntrySyncPayload {
  id: string;
  ticket_number: string;
  entry_source?: EntrySource;
  plate_number: string | null;
  vehicle_type_id: number | null;
  entry_time: string;
  entry_shift_id: ShiftId;
  billing_month: string;
}

export interface ParkingExitSyncPayload {
  transaction_id: string;
  exit_time: string;
  exit_shift_id: ShiftId;
  payment_method: PaymentMethod;
  vip_reason?: string;
  vehicle_type_id?: number;
  downgrade_reason?: string;
}

export interface OfflineClaimPayload {
  id: string;
  ticket_number: string;
  vehicle_type_id: number;
  payment_method: PaymentMethod;
  vip_reason?: string;
  exit_shift_id: ShiftId;
  entry_time_estimate?: string;
}

export interface OfflineClaimSyncPayload {
  id: string;
  ticket_number: string;
  vehicle_type_id: number;
  payment_method: PaymentMethod;
  vip_reason?: string;
  exit_shift_id: ShiftId;
  entry_time_estimate?: string;
  exit_time: string;
}

export interface LostTicketPayload {
  id: string;
  plate_number: string;
  owner_note: string;
  vehicle_type_id: number;
  payment_method: 'CASH' | 'QRIS';
  apply_fine: boolean;
  exit_shift_id: ShiftId;
  device_prefix?: string;
}

export interface LostTicketResponse {
  transaction: ParkingTransaction;
  audit_log: ExceptionAuditLogItem;
  activeShift: ShiftRecord | null;
  base_rate: number;
  fine_amount: number;
  matched_dispenser_ticket: boolean;
}

export interface BulkCancelDispenserPayload {
  transaction_ids: string[];
  reason_notes: string;
}

export interface BulkCancelDispenserResponse {
  cancelled_count: number;
  cancelled_ids: string[];
  skipped_ids: string[];
}

export type ExceptionActionType =
  | 'CANCELLED'
  | 'VIP'
  | 'LOST_TICKET'
  | 'DOWNGRADE'
  | 'GATE_OVERRIDE';
export type ExceptionReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'FLAGGED';
export type CancelReasonCategory =
  | 'Salah Input Plat'
  | 'Salah Jenis Kendaraan'
  | 'Kendaraan Batal Masuk'
  | 'Lainnya';

export const CANCEL_REASON_OPTIONS: readonly CancelReasonCategory[] = [
  'Salah Input Plat',
  'Salah Jenis Kendaraan',
  'Kendaraan Batal Masuk',
  'Lainnya',
];

export type GateChannel = 'CH1' | 'CH2';
export type GateOverrideReasonCategory =
  | 'Kendaraan Darurat / Ambulans'
  | 'Sensor / Tombol Arcade Macet'
  | 'Karcis Tidak Keluar / Kertas Habis'
  | 'Tamu VIP / Pengelola'
  | 'Portal Gagal Terbuka Otomatis'
  | 'Lainnya';

export const GATE_OVERRIDE_REASON_OPTIONS: readonly GateOverrideReasonCategory[] = [
  'Kendaraan Darurat / Ambulans',
  'Sensor / Tombol Arcade Macet',
  'Karcis Tidak Keluar / Kertas Habis',
  'Tamu VIP / Pengelola',
  'Portal Gagal Terbuka Otomatis',
  'Lainnya',
];

export interface GateOverridePayload {
  id?: string;
  gate_channel: GateChannel;
  reason_category: GateOverrideReasonCategory;
  reason_notes?: string;
  shift_id?: ShiftId | null;
}

export interface GateOverrideSyncPayload {
  id: string;
  gate_channel: GateChannel;
  reason_category: GateOverrideReasonCategory;
  reason_notes?: string;
  shift_id?: ShiftId | null;
  created_at: string;
}

export interface CancelParkingPayload {
  transaction_id: string;
  reason_category: CancelReasonCategory;
  reason_notes?: string;
}

export interface ParkingCancelSyncPayload {
  transaction_id: string;
  reason_category: CancelReasonCategory;
  reason_notes?: string;
  cancelled_at: string;
}

export interface ExceptionAuditLogItem {
  id: string;
  transaction_id: string;
  ticket_number: string;
  plate_number: string;
  vehicle_type_name: string;
  normal_rate: number;
  action_type: ExceptionActionType;
  reason_category: string;
  reason_notes: string | null;
  shift_id: number | null;
  actor_user_id: number;
  actor_name: string;
  review_status: ExceptionReviewStatus;
  reviewed_by: number | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  billing_month: string;
  created_at: string;
}

export interface ExceptionAuditSummary {
  cancelled_count: number;
  cancelled_amount: number;
  vip_count: number;
  vip_amount: number;
  pending_review_count: number;
  lost_ticket_count?: number;
  lost_ticket_amount?: number;
  downgrade_count?: number;
  downgrade_amount?: number;
  gate_override_count?: number;
}

export interface ExceptionAuditListResponse {
  items: ExceptionAuditLogItem[];
  total: number;
  page: number;
  limit: number;
  summary: ExceptionAuditSummary;
}

export interface ReviewExceptionPayload {
  review_status: 'APPROVED' | 'FLAGGED';
  review_notes?: string;
}

export type SyncQueueItem =
  | {
      localId?: number;
      idempotencyKey: string;
      operation: 'SHIFT_OPEN';
      payload: ShiftOpenSyncPayload;
      createdAt: string;
    }
  | {
      localId?: number;
      idempotencyKey: string;
      operation: 'PARKING_ENTRY';
      payload: ParkingEntrySyncPayload;
      createdAt: string;
    }
  | {
      localId?: number;
      idempotencyKey: string;
      operation: 'PARKING_EXIT';
      payload: ParkingExitSyncPayload;
      createdAt: string;
    }
  | {
      localId?: number;
      idempotencyKey: string;
      operation: 'CANCEL';
      payload: ParkingCancelSyncPayload;
      createdAt: string;
    }
  | {
      localId?: number;
      idempotencyKey: string;
      operation: 'OFFLINE_CLAIM';
      payload: OfflineClaimSyncPayload;
      createdAt: string;
    }
  | {
      localId?: number;
      idempotencyKey: string;
      operation: 'GATE_OVERRIDE';
      payload: GateOverrideSyncPayload;
      createdAt: string;
    };

export interface SyncBatchPayload {
  items: SyncQueueItem[];
}

export interface SyncBatchFailedItem {
  idempotencyKey: string;
  error: string;
}

export interface SyncBatchResponse {
  syncedKeys: string[];
  skipped_already_completed?: string[];
  skipped_already_claimed?: string[];
  failed: SyncBatchFailedItem[];
  activeShift: ShiftRecord | null;
}

export interface DashboardKpis {
  cumulativeRevenue: number;
  yearlyRevenue: number;
  yearlyVehicles: number;
  currentMonthRevenue: number;
  currentMonthCash: number;
  currentMonthQris: number;
  currentMonthVehicles: number;
  currentMonthVipCount: number;
}

export interface MonthlyTrendItem {
  billing_month: string;
  total_revenue: number;
  total_vehicles: number;
  source: 'summary' | 'live';
}

export interface VehicleBreakdownItem {
  vehicle_type_id: number;
  vehicle_name: string;
  unit_count: number;
  total_revenue: number;
}

export interface DashboardTransactionsPage {
  items: ParkingTransaction[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DashboardReportResponse {
  billingMonth: string;
  currentMonth: string;
  reportYear: string;
  kpis: DashboardKpis;
  monthlyTrend: MonthlyTrendItem[];
  vehicleBreakdown: VehicleBreakdownItem[];
  transactions: DashboardTransactionsPage;
  vehicles: VehicleType[];
}

export interface RollupPayload {
  billing_month: string;
  purge_transactions?: boolean;
}

export interface RollupResponse {
  billing_month: string;
  upserted_rows: number;
  total_vehicles: number;
  total_revenue: number;
  purged_transactions: number;
  closed_at: string;
}

export interface PurgeableMonthItem {
  billing_month: string;
  detail_rows_count: number;
  summary_total_vehicles: number;
}

export interface PurgePayload {
  billing_month: string;
}

export interface PurgeResponse {
  success: true;
  billing_month: string;
  deleted_rows: number;
  db_size_bytes_after: number;
}

export interface StorageStatusCounts {
  total_transactions: number;
  current_month_transactions: number;
  purgeable_old_transactions: number;
  monthly_summaries: number;
  shifts: number;
}

export interface StorageStatusResponse {
  db_size_bytes: number;
  db_size_mb: number;
  max_limit_mb: number;
  usage_percent: number;
  counts: StorageStatusCounts;
}

export interface ExportMonthSummaryItem {
  vehicle_type_id: number;
  vehicle_name: string;
  total_vehicles: number;
  total_cash_count: number;
  total_cash_amount: number;
  total_qris_count: number;
  total_qris_amount: number;
  total_vip_count: number;
  total_revenue: number;
  closed_at: string;
}

export interface ExportMonthTransactionRow {
  ticket_number: string;
  plate_number: string | null;
  vehicle_name: string | null;
  entry_time: string;
  exit_time: string | null;
  status: ParkingStatus;
  payment_method: PaymentMethod | null;
  amount: number;
  is_vip: number;
  vip_reason: string | null;
  entry_shift_id: number;
  exit_shift_id: number | null;
}

export interface ExportMonthResponse {
  billing_month: string;
  total_rows: number;
  summaries: ExportMonthSummaryItem[];
  rows: ExportMonthTransactionRow[];
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  activeShift?: ShiftRecord;
}

export interface HardwareBridgeArduinoStatus {
  connected: boolean;
  reconnecting?: boolean;
  activePort: string | null;
  configuredPort: string;
  baudRate: number;
  autoDetect: boolean;
  lastError: string | null;
}

export interface HardwareBridgePrinterStatus {
  mode: string;
  target: string;
  usbPrinterName: string;
  lanPrinterHost: string;
  lanPrinterPort: number;
  simulatorHost: string;
  simulatorPort: number;
  printerTimeoutMs: number;
}

export interface HardwareBridgeStatus {
  ok: boolean;
  wsClients: number;
  uptimeSeconds: number;
  bridge: {
    host: string;
    port: number;
    uptimeSeconds: number;
    wsClients: number;
  };
  arduino: HardwareBridgeArduinoStatus;
  printer: HardwareBridgePrinterStatus;
  config?: {
    siteName?: string;
    lostTicketFine?: number;
  };
}

export interface HardwareBridgeEntryEvent {
  type: 'ENTRY_PRESSED';
  timestamp: string;
}

export interface HardwareBridgePrintPayload {
  ticketNumber?: string;
  entryTime?: string;
  siteName?: string;
  footerMessage?: string;
  barcodeMode?: TicketBarcodeMode;
  lostTicketFine?: number;
  vehicleName?: string;
  rateText?: string;
  isReprint?: boolean;
  reprintTime?: string;
  rawEscPosBase64?: string;
}

export interface NomorParkirDesktopApi {
  readonly isDesktop: true;
  readonly version: string;
  readonly bridgeUrl: string;
}

declare global {
  interface Window {
    nomorParkirDesktop?: NomorParkirDesktopApi;
  }
}
