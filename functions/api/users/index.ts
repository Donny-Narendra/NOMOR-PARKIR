import type { CreateUserPayload, UserPublic, UserRole } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { hashPassword } from '../_lib/password';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

function isValidRole(role: unknown): role is UserRole {
  return role === 'ADMIN' || role === 'PENGAWAS' || role === 'PETUGAS';
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await context.env.DB.prepare(
    'SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC'
  ).all<UserPublic>();

  return jsonResponse({ users: result.results }, 200);
};

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<CreateUserPayload>;
  try {
    body = (await context.request.json()) as Partial<CreateUserPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  const role = body.role;
  const isActive = body.is_active === 0 ? 0 : 1;

  if (!username || username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) {
    return errorResponse('Username minimal 3 karakter (huruf kecil, angka, titik, strip, atau garis bawah).', 400);
  }
  if (password.length < 6) {
    return errorResponse('Password minimal 6 karakter.', 400);
  }
  if (!fullName) {
    return errorResponse('Nama lengkap wajib diisi.', 400);
  }
  if (!isValidRole(role)) {
    return errorResponse('Role harus ADMIN, PENGAWAS, atau PETUGAS.', 400);
  }

  const existing = await context.env.DB.prepare(
    'SELECT id FROM users WHERE username = ? LIMIT 1'
  )
    .bind(username)
    .first<{ id: number }>();

  if (existing) {
    return errorResponse('Username sudah digunakan.', 409);
  }

  const passwordHash = await hashPassword(password);
  const inserted = await context.env.DB.prepare(
    'INSERT INTO users (username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?) RETURNING id, username, full_name, role, is_active, created_at'
  )
    .bind(username, passwordHash, fullName, role, isActive)
    .first<UserPublic>();

  if (!inserted) {
    return errorResponse('Gagal membuat pengguna baru.', 500);
  }

  return jsonResponse({ user: inserted }, 201);
};
