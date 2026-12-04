import type { ParkingTransaction } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(context.request.url);
  const query = url.searchParams.get('q')?.trim() ?? '';

  const baseSelect = `
    SELECT
      pt.id,
      pt.ticket_number,
      pt.plate_number,
      pt.vehicle_type_id,
      vt.name AS vehicle_name,
      vt.flat_rate,
      vt.shortcut_key,
      pt.entry_time,
      pt.exit_time,
      pt.entry_shift_id,
      pt.exit_shift_id,
      pt.status,
      pt.payment_method,
      pt.amount,
      pt.is_vip,
      pt.vip_reason,
      pt.billing_month,
      pt.created_at
    FROM parking_transactions pt
    INNER JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
    WHERE pt.status = 'PARKED'
  `;

  if (query.length > 0) {
    const pattern = `%${query.toUpperCase()}%`;
    const result = await context.env.DB.prepare(
      `${baseSelect} AND (UPPER(pt.ticket_number) LIKE ? OR UPPER(pt.plate_number) LIKE ?)
       ORDER BY pt.entry_time DESC LIMIT 100`
    )
      .bind(pattern, pattern)
      .all<ParkingTransaction>();
    return jsonResponse({ transactions: result.results }, 200);
  }

  const result = await context.env.DB.prepare(
    `${baseSelect} ORDER BY pt.entry_time DESC LIMIT 100`
  ).all<ParkingTransaction>();

  return jsonResponse({ transactions: result.results }, 200);
};
