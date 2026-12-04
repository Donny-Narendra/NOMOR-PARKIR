import type { UserRole } from '../../../src/types/domain';
import { parseCookie, SESSION_COOKIE_NAME, verifySessionToken } from './jwt';
import { errorResponse, type ApiContext, type AuthenticatedUser } from './types';

export type AuthResult =
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; response: Response };

export async function getAuthenticatedUser(
  context: ApiContext
): Promise<AuthenticatedUser | null> {
  const cookieHeader = context.request.headers.get('Cookie');
  const token = parseCookie(cookieHeader, SESSION_COOKIE_NAME);
  if (!token) {
    return null;
  }

  const claims = await verifySessionToken(token, context.env.JWT_SECRET);
  if (!claims) {
    return null;
  }

  const userId = Number.parseInt(claims.sub, 10);
  if (!Number.isFinite(userId)) {
    return null;
  }

  return {
    id: userId,
    username: claims.username,
    full_name: claims.full_name,
    role: claims.role,
    is_active: 1,
    created_at: '',
  };
}

export async function requireRoles(
  context: ApiContext,
  allowedRoles: readonly UserRole[]
): Promise<AuthResult> {
  const user = await getAuthenticatedUser(context);
  if (!user) {
    return {
      ok: false,
      response: errorResponse('Sesi tidak valid atau telah berakhir. Silakan login kembali.', 401),
    };
  }

  if (!allowedRoles.includes(user.role)) {
    return {
      ok: false,
      response: errorResponse('Anda tidak memiliki izin untuk mengakses sumber daya ini.', 403),
    };
  }

  return { ok: true, user };
}
