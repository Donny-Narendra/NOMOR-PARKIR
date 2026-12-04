import type { UpdateUserPayload, UserPublic, UserRole } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { hashPassword } from '../_lib/password';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

function isValidRole(role: unknown): role is UserRole {
  return role === 'ADMIN' || role === 'PENGAWAS' || role === 'PETUGAS';
}

export const onRequestPut = async (
  context: ApiContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  const rawId = context.params['id'];
  const idStr = Array.isArray(rawId) ? rawId[0] : rawId;
  const id = Number.parseInt(idStr ?? '', 10);
  if (!Number.isFinite(id) || id <= 0) {
    return errorResponse('ID pengguna tidak valid.', 400);
  }

  let body: Partial<UpdateUserPayload>;
  try {
    body = (await context.request.json()) as Partial<UpdateUserPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  const role = body.role;
  const isActive = body.is_active === 0 ? 0 : 1;
  const newPassword = typeof body.password === 'string' ? body.password : '';

  if (!fullName) {
    return errorResponse('Nama lengkap wajib diisi.', 400);
  }
  if (!isValidRole(role)) {
    return errorResponse('Role harus ADMIN, PENGAWAS, atau PETUGAS.', 400);
  }
  if (newPassword.length > 0 && newPassword.length < 6) {
    return errorResponse('Password baru minimal 6 karakter.', 400);
  }

  let updated: UserPublic | null = null;
  if (newPassword.length > 0) {
    const passwordHash = await hashPassword(newPassword);
    updated = await context.env.DB.prepare(
      'UPDATE users SET full_name = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ? RETURNING id, username, full_name, role, is_active, created_at'
    )
      .bind(fullName, role, isActive, passwordHash, id)
      .first<UserPublic>();
  } else {
    updated = await context.env.DB.prepare(
      'UPDATE users SET full_name = ?, role = ?, is_active = ? WHERE id = ? RETURNING id, username, full_name, role, is_active, created_at'
    )
      .bind(fullName, role, isActive, id)
      .first<UserPublic>();
  }

  if (!updated) {
    return errorResponse('Pengguna tidak ditemukan.', 404);
  }

  return jsonResponse({ user: updated }, 200);
};
