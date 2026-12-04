import type { UpdateVehiclePayload, VehicleType } from '../../../../src/types/domain';
import { requireRoles } from '../../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../../_lib/types';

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
    return errorResponse('ID jenis kendaraan tidak valid.', 400);
  }

  let body: Partial<UpdateVehiclePayload>;
  try {
    body = (await context.request.json()) as Partial<UpdateVehiclePayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const flatRate = typeof body.flat_rate === 'number' ? Math.trunc(body.flat_rate) : Number.NaN;
  const shortcutKey = typeof body.shortcut_key === 'string' ? body.shortcut_key.trim() : '';
  const isActive = body.is_active === 0 ? 0 : 1;

  if (!name) {
    return errorResponse('Nama jenis kendaraan wajib diisi.', 400);
  }
  if (!Number.isFinite(flatRate) || flatRate < 0) {
    return errorResponse('Tarif flat harus berupa angka >= 0.', 400);
  }
  if (!shortcutKey || shortcutKey.length > 4) {
    return errorResponse('Shortcut keyboard wajib diisi (maks 4 karakter).', 400);
  }

  const updated = await context.env.DB.prepare(
    'UPDATE vehicle_types SET name = ?, flat_rate = ?, shortcut_key = ?, is_active = ? WHERE id = ? RETURNING id, name, flat_rate, shortcut_key, is_active'
  )
    .bind(name, flatRate, shortcutKey, isActive, id)
    .first<VehicleType>();

  if (!updated) {
    return errorResponse('Jenis kendaraan tidak ditemukan.', 404);
  }

  return jsonResponse({ vehicle: updated }, 200);
};
