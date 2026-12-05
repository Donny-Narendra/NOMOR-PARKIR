import type { LoginPayload, UserPublic } from '../../../src/types/domain';
import { buildSessionCookie, signSessionToken } from '../_lib/jwt';
import { verifyPassword } from '../_lib/password';
import { errorResponse, jsonResponse, type ApiContext, type UserRow } from '../_lib/types';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  let body: Partial<LoginPayload>;
  try {
    body = (await context.request.json()) as Partial<LoginPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    return errorResponse('Username dan password wajib diisi.', 400);
  }

  const row = await context.env.DB.prepare(
    'SELECT id, username, password_hash, full_name, role, is_active, created_at FROM users WHERE username = ? LIMIT 1'
  )
    .bind(username)
    .first<UserRow>();

  if (!row || row.is_active !== 1) {
    return errorResponse('Username atau password salah, atau akun dinonaktifkan.', 401);
  }

  const passwordValid = await verifyPassword(password, row.password_hash);
  if (!passwordValid) {
    return errorResponse('Username atau password salah, atau akun dinonaktifkan.', 401);
  }

  const sessionId = crypto.randomUUID();
  await context.env.DB.prepare('UPDATE users SET active_session_id = ? WHERE id = ?')
    .bind(sessionId, row.id)
    .run();

  const token = await signSessionToken(
    {
      sub: String(row.id),
      username: row.username,
      full_name: row.full_name,
      role: row.role,
      sid: sessionId,
    },
    context.env.JWT_SECRET
  );

  const user: UserPublic = {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    role: row.role,
    is_active: row.is_active,
    created_at: row.created_at,
  };

  return jsonResponse({ user }, 200, {
    'Set-Cookie': buildSessionCookie(token, context.request.url),
  });
};
