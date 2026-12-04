import Dexie, { type Table } from 'dexie';
import type {
  ParkingTransaction,
  ShiftRecord,
  SyncQueueItem,
  UserRole,
  VehicleType,
} from '../types/domain';

export interface OfflineSessionRecord {
  key: 'current';
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  last_login_at: string;
  auth_mode: 'online' | 'offline';
}

export interface OfflineUserRecord {
  username: string;
  id: number;
  full_name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  password_hash: string;
  last_login_at: string;
}

export interface LocalActiveShiftRecord {
  key: 'current';
  shift: ShiftRecord;
}

export class NomorParkirOfflineDb extends Dexie {
  sync_queue!: Table<SyncQueueItem, number>;
  cached_vehicles!: Table<VehicleType, number>;
  local_parked!: Table<ParkingTransaction, string>;
  offline_session!: Table<OfflineSessionRecord, string>;
  offline_users!: Table<OfflineUserRecord, string>;
  local_active_shift!: Table<LocalActiveShiftRecord, string>;

  constructor() {
    super('nomor_parkir_offline_db');
    this.version(1).stores({
      sync_queue: '++localId, &idempotencyKey, operation, createdAt',
      cached_vehicles: 'id, shortcut_key, is_active',
      local_parked: 'id, ticket_number, plate_number, entry_time',
    });
    this.version(2).stores({
      sync_queue: '++localId, &idempotencyKey, operation, createdAt',
      cached_vehicles: 'id, shortcut_key, is_active',
      local_parked: 'id, ticket_number, plate_number, entry_time',
      offline_session: 'key',
      offline_users: '&username',
      local_active_shift: 'key',
    });
  }
}

export const offlineDb = new NomorParkirOfflineDb();
