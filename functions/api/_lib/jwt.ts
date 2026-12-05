import { SignJWT, jwtVerify } from 'jose';
import type { UserRole } from '../../../src/types/domain';

export const SESSION_COOKIE_NAME = 'np_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 jam (1 shift panjang)
const DEV_FALLBACK_SECRET = 'nomor-parkir-dev-fallback-secret-change-in-prod-2026';

export interface SessionClaims {
  sub: string;
  username: string;
  full_name: string;
  role: UserRole;
  sid: string;
}

function getSecretKey(rawSecret?: string): Uint8Array {
  const secret = rawSecret && rawSecret.trim().length >= 16 ? rawSecret : DEV_FALLBACK_SECRET;
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  claims: SessionClaims,
  rawSecret?: string
): Promise<string> {
  const key = getSecretKey(rawSecret);
  return new SignJWT({
    username: claims.username,
    full_name: claims.full_name,
    role: claims.role,
    sid: claims.sid,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(key);
}

export async function verifySessionToken(
  token: string,
  rawSecret?: string
): Promise<SessionClaims | null> {
  try {
    const key = getSecretKey(rawSecret);
    const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
    const sub = payload.sub;
    const username = payload['username'];
    const fullName = payload['full_name'];
    const role = payload['role'];
    const sid = payload['sid'];

    if (
      typeof sub !== 'string' ||
      typeof username !== 'string' ||
      typeof sid !== 'string' ||
      sid.length === 0 ||
      (role !== 'ADMIN' && role !== 'PENGAWAS' && role !== 'PETUGAS')
    ) {
      return null;
    }

    return {
      sub,
      username,
      full_name: typeof fullName === 'string' && fullName.length > 0 ? fullName : username,
      role,
      sid,
    };
  } catch {
    return null;
  }
}

export function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;
    const key = pair.slice(0, eqIndex).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(eqIndex + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookie(token: string, requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secureFlag}`;
}

export function buildLogoutCookie(requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const secureFlag = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`;
}
