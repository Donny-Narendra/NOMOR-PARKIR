import Dexie, { type Table } from 'dexie';
import type { ParkingTransaction, SyncQueueItem, VehicleType } from '../types/domain';

export class NomorParkirOfflineDb extends Dexie {
  sync_queue!: Table<SyncQueueItem, number>;
  cached_vehicles!: Table<VehicleType, number>;
  local_parked!: Table<ParkingTransaction, string>;

  constructor() {
    super('nomor_parkir_offline_db');
    this.version(1).stores({
      sync_queue: '++localId, &idempotencyKey, operation, createdAt',
      cached_vehicles: 'id, shortcut_key, is_active',
      local_parked: 'id, ticket_number, plate_number, entry_time',
    });
  }
}

export const offlineDb = new NomorParkirOfflineDb();
