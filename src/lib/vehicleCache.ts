import { offlineDb } from '../db/offlineDb';
import { api } from './api';
import type { VehicleType } from '../types/domain';

export async function cacheVehiclesToIndexedDb(vehicles: readonly VehicleType[]): Promise<void> {
  await offlineDb.transaction('rw', offlineDb.cached_vehicles, async () => {
    await offlineDb.cached_vehicles.clear();
    if (vehicles.length > 0) {
      await offlineDb.cached_vehicles.bulkPut([...vehicles]);
    }
  });
}

export async function upsertCachedVehicle(vehicle: VehicleType): Promise<void> {
  await offlineDb.cached_vehicles.put(vehicle);
}

export async function getCachedActiveVehicles(): Promise<VehicleType[]> {
  return offlineDb.cached_vehicles
    .filter((v) => v.is_active === 1)
    .sortBy('shortcut_key');
}

export async function refreshVehiclesCacheFromApi(): Promise<VehicleType[]> {
  const { vehicles } = await api.vehicles.list();
  await cacheVehiclesToIndexedDb(vehicles);
  return vehicles;
}
