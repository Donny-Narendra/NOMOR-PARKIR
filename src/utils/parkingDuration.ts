export const OVERNIGHT_THRESHOLD_MS = 24 * 60 * 60 * 1000;

export function isOvernightParked(entryTime: string, nowMs: number = Date.now()): boolean {
  const entryMs = new Date(entryTime).getTime();
  if (Number.isNaN(entryMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return nowMs - entryMs >= OVERNIGHT_THRESHOLD_MS;
}

export function formatParkedDuration(entryTime: string, nowMs: number = Date.now()): string {
  const entryMs = new Date(entryTime).getTime();
  if (Number.isNaN(entryMs) || !Number.isFinite(nowMs)) {
    return '-';
  }

  const diffMs = Math.max(0, nowMs - entryMs);
  const totalMinutes = Math.floor(diffMs / 60_000);

  if (totalMinutes < 60) {
    return `${totalMinutes} mnt`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    const remainingMinutes = totalMinutes % 60;
    return remainingMinutes === 0 ? `${totalHours} jam` : `${totalHours} jam ${remainingMinutes} mnt`;
  }

  const days = Math.floor(totalHours / 24);
  const remainingHours = totalHours % 24;
  return remainingHours === 0 ? `${days} hr` : `${days} hr ${remainingHours} jam`;
}

export function formatEntryDateTimeShort(entryTime: string, nowMs: number = Date.now()): string {
  const entryDate = new Date(entryTime);
  if (Number.isNaN(entryDate.getTime()) || !Number.isFinite(nowMs)) {
    return entryTime;
  }

  const nowDate = new Date(nowMs);
  const sameDay =
    entryDate.getFullYear() === nowDate.getFullYear() &&
    entryDate.getMonth() === nowDate.getMonth() &&
    entryDate.getDate() === nowDate.getDate();

  const hours = String(entryDate.getHours()).padStart(2, '0');
  const minutes = String(entryDate.getMinutes()).padStart(2, '0');
  if (sameDay) {
    return `${hours}.${minutes}`;
  }

  const day = String(entryDate.getDate()).padStart(2, '0');
  const month = String(entryDate.getMonth() + 1).padStart(2, '0');
  return `${day}/${month} ${hours}.${minutes}`;
}

export function formatEntryDateTimeFull(entryTime: string): string {
  const entryDate = new Date(entryTime);
  if (Number.isNaN(entryDate.getTime())) {
    return entryTime;
  }

  const day = String(entryDate.getDate()).padStart(2, '0');
  const month = String(entryDate.getMonth() + 1).padStart(2, '0');
  const hours = String(entryDate.getHours()).padStart(2, '0');
  const minutes = String(entryDate.getMinutes()).padStart(2, '0');
  return `${day}/${month} ${hours}:${minutes}`;
}
