import type { UserRole } from '../../../src/types/domain';
import { parseCookie, SESSION_COOKIE_NAME, verifySessionToken } from './jwt';
import { errorResponse, type ApiContext, type AuthenticatedUser } from './types';

export type SessionAuthResult =
  | { ok: true; user: AuthenticatedUser; sid: string }
  | { ok: false; reason: 'UNAUTHENTICATED' | 'SESSION_REPLACED'; response: Response };

export type AuthResult =
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; response: Response };

export async function authenticateRequest(context: ApiContext): Promise<SessionAuthResult> {
  const cookieHeader = context.request.headers.get('Cookie');
  const token = parseCookie(cookieHeader, SESSION_COOKIE_NAME);
  if (!token) {
    return {
      ok: false,
      reason: 'UNAUTHENTICATED',
      response: errorResponse('Sesi tidak valid atau telah berakhir. Silakan login kembali.', 401),
    };
  }

  const claims = await verifySessionToken(token, context.env.JWT_SECRET);
  if (!claims) {
    return {
      ok: false,
      reason: 'UNAUTHENTICATED',
      response: errorResponse('Sesi tidak valid atau telah berakhir. Silakan login kembali.', 401),
    };
  }

  const userId = Number.parseInt(claims.sub, 10);
  if (!Number.isFinite(userId)) {
    return {
      ok: false,
      reason: 'UNAUTHENTICATED',
      response: errorResponse('Sesi tidak valid atau telah berakhir. Silakan login kembali.', 401),
    };
  }

  // Primary Key lookup = tepat 1 row read di Cloudflare D1
  const row = await context.env.DB.prepare(
    'SELECT active_session_id, is_active FROM users WHERE id = ?'
  )
    .bind(userId)
    .first<{ active_session_id: string | null; is_active: number }>();

  if (!row || row.is_active === 0 || row.active_session_id !== claims.sid) {
    return {
      ok: false,
      reason: 'SESSION_REPLACED',
      response: errorResponse(
        'Akun ini sedang digunakan di perangkat lain. Silakan login ulang.',
        401,
        { code: 'SESSION_REPLACED' }
      ),
    };
  }

  return {
    ok: true,
    sid: claims.sid,
    user: {
      id: userId,
      username: claims.username,
      full_name: claims.full_name,
      role: claims.role,
      is_active: 1,
      created_at: '',
    },
  };
}

export async function getAuthenticatedUser(
  context: ApiContext
): Promise<AuthenticatedUser | null> {
  const auth = await authenticateRequest(context);
  return auth.ok ? auth.user : null;
}

export async function requireRoles(
  context: ApiContext,
  allowedRoles: readonly UserRole[]
): Promise<AuthResult> {
  const auth = await authenticateRequest(context);
  if (!auth.ok) {
    return {
      ok: false,
      response: auth.response,
    };
  }

  if (!allowedRoles.includes(auth.user.role)) {
    return {
      ok: false,
      response: errorResponse('Anda tidak memiliki izin untuk mengakses sumber daya ini.', 403),
    };
  }

  return { ok: true, user: auth.user };
}
