import { offlineDb, type OfflineSessionRecord } from '../db/offlineDb';
import type { UserPublic } from '../types/domain';

export const OFFLINE_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 jam
const PBKDF2_ITERATIONS = 100000;
const KEY_LENGTH_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    out[i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

async function derivePbkdf2(
  plain: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(plain),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(salt).buffer;
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_LENGTH_BITS
  );
  return new Uint8Array(bits);
}

export async function hashPasswordClient(plain: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePbkdf2(plain, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyPasswordClient(plain: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
    return false;
  }
  const iterations = Number.parseInt(parts[1] ?? '', 10);
  const saltHex = parts[2] ?? '';
  const expectedHex = parts[3] ?? '';
  if (!Number.isFinite(iterations) || iterations < 1000) {
    return false;
  }
  const salt = hexToBytes(saltHex);
  const expected = hexToBytes(expectedHex);
  if (salt.length === 0 || expected.length === 0) {
    return false;
  }
  const actual = await derivePbkdf2(plain, salt, iterations);
  return constantTimeEqual(actual, expected);
}

export function toUserPublic(
  record: Pick<
    OfflineSessionRecord,
    'id' | 'username' | 'full_name' | 'role' | 'is_active' | 'created_at'
  >
): UserPublic {
  return {
    id: record.id,
    username: record.username,
    full_name: record.full_name,
    role: record.role,
    is_active: record.is_active,
    created_at: record.created_at,
  };
}

export function isOfflineSessionValid(lastLoginAt: string): boolean {
  const timestamp = Date.parse(lastLoginAt);
  if (!Number.isFinite(timestamp)) {
    return false;
  }
  const ageMs = Date.now() - timestamp;
  return ageMs >= 0 && ageMs <= OFFLINE_SESSION_MAX_AGE_MS;
}

export async function saveOfflineSession(
  user: UserPublic,
  authMode: 'online' | 'offline'
): Promise<void> {
  await offlineDb.offline_session.put({
    key: 'current',
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
    created_at: user.created_at,
    last_login_at: new Date().toISOString(),
    auth_mode: authMode,
  });
}

export async function loadValidOfflineSession(): Promise<OfflineSessionRecord | null> {
  const session = await offlineDb.offline_session.get('current');
  if (!session) {
    return null;
  }
  if (!isOfflineSessionValid(session.last_login_at)) {
    await offlineDb.offline_session.delete('current');
    return null;
  }
  return session;
}

export async function clearOfflineSession(): Promise<void> {
  await offlineDb.offline_session.delete('current');
}

export async function saveOfflineUserCredential(
  user: UserPublic,
  plainPassword: string
): Promise<void> {
  const normalizedUsername = user.username.trim().toLowerCase();
  const passwordHash = await hashPasswordClient(plainPassword);
  await offlineDb.offline_users.put({
    username: normalizedUsername,
    id: user.id,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
    created_at: user.created_at,
    password_hash: passwordHash,
    last_login_at: new Date().toISOString(),
  });
}

export async function verifyOfflineLogin(
  username: string,
  plainPassword: string
): Promise<UserPublic | null> {
  const normalizedUsername = username.trim().toLowerCase();
  if (!normalizedUsername || !plainPassword) {
    return null;
  }
  const storedUser = await offlineDb.offline_users.get(normalizedUsername);
  if (!storedUser || storedUser.is_active !== 1) {
    return null;
  }
  const valid = await verifyPasswordClient(plainPassword, storedUser.password_hash);
  if (!valid) {
    return null;
  }
  return toUserPublic(storedUser);
}
