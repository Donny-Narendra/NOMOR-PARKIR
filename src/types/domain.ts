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

export interface ShiftRecord {
  id: number;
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

export interface ParkingTransaction {
  id: string;
  ticket_number: string;
  plate_number: string;
  vehicle_type_id: number;
  vehicle_name: string;
  flat_rate: number;
  shortcut_key: string;
  entry_time: string;
  exit_time: string | null;
  entry_shift_id: number;
  exit_shift_id: number | null;
  status: ParkingStatus;
  payment_method: PaymentMethod | null;
  amount: number;
  is_vip: number;
  vip_reason: string | null;
  billing_month: string;
  created_at: string;
}

export interface ParkingEntryPayload {
  id?: string;
  plate_number: string;
  vehicle_type_id: number;
}

export interface ParkingExitPayload {
  transaction_id: string;
  payment_method: PaymentMethod;
  vip_reason?: string;
}

export type PrinterPrintMode = 'webusb' | 'bluetooth' | 'browser_kiosk';
export type PrinterPaperWidth = '58mm' | '80mm';

export interface ThermalPrinterConfig {
  mode: PrinterPrintMode;
  paperWidth: PrinterPaperWidth;
  venueName: string;
  footerMessage: string;
}

export type SyncOperationType = 'PARKING_ENTRY' | 'PARKING_EXIT';

export interface ParkingEntrySyncPayload {
  id: string;
  ticket_number: string;
  plate_number: string;
  vehicle_type_id: number;
  entry_time: string;
  entry_shift_id: number;
  billing_month: string;
}

export interface ParkingExitSyncPayload {
  transaction_id: string;
  exit_time: string;
  exit_shift_id: number;
  payment_method: PaymentMethod;
  vip_reason?: string;
}

export type SyncQueueItem =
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
  failed: SyncBatchFailedItem[];
  activeShift: ShiftRecord | null;
}

export interface DashboardKpis {
  cumulativeRevenue: number;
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
  kpis: DashboardKpis;
  monthlyTrend: MonthlyTrendItem[];
  vehicleBreakdown: VehicleBreakdownItem[];
  transactions: DashboardTransactionsPage;
  vehicles: VehicleType[];
}

export interface RollupPayload {
  billing_month: string;
}

export interface RollupResponse {
  billing_month: string;
  upserted_rows: number;
  total_vehicles: number;
  total_revenue: number;
  closed_at: string;
}

export interface ApiErrorResponse {
  error: string;
}
