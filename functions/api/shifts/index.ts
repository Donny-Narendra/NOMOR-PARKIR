import type { ShiftRecord } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { jsonResponse, type ApiContext } from '../_lib/types';

interface ShiftTotalsRow {
  cash_total: number | null;
  qris_total: number | null;
  vip_total: number | null;
}

const BASE_SHIFT_SELECT = `
  SELECT
    s.id,
    s.user_id,
    u.full_name AS user_full_name,
    s.opened_at,
    s.closed_at,
    s.opening_cash,
    s.expected_cash,
    s.actual_cash,
    s.expected_qris,
    s.vip_count,
    s.status,
    s.verified_by,
    v.full_name AS verified_by_name,
    s.notes,
    COALESCE((
      SELECT SUM(CASE WHEN eal.action_type = 'CANCELLED' THEN 1 ELSE 0 END)
      FROM exception_audit_logs eal
      WHERE eal.shift_id = s.id
    ), 0) AS cancelled_count,
    COALESCE((
      SELECT SUM(CASE WHEN eal.review_status = 'PENDING_REVIEW' THEN 1 ELSE 0 END)
      FROM exception_audit_logs eal
      WHERE eal.shift_id = s.id
    ), 0) AS pending_review_count
  FROM shifts s
  INNER JOIN users u ON u.id = s.user_id
  LEFT JOIN users v ON v.id = s.verified_by
`;

export async function computeLiveShiftTotals(
  db: D1Database,
  shift: ShiftRecord
): Promise<ShiftRecord> {
  if (shift.status !== 'OPEN') {
    return shift;
  }

  const totals = await db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_total,
        COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS qris_total,
        COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS vip_total
       FROM parking_transactions
       WHERE exit_shift_id = ? AND status = 'COMPLETED'`
    )
    .bind(shift.id)
    .first<ShiftTotalsRow>();

  const cashSales = totals?.cash_total ?? 0;
  const qrisSales = totals?.qris_total ?? 0;
  const vipTotal = totals?.vip_total ?? 0;

  return {
    ...shift,
    expected_cash: shift.opening_cash + cashSales,
    expected_qris: qrisSales,
    vip_count: vipTotal,
  };
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(context.request.url);
  const dateParam = url.searchParams.get('date')?.trim() ?? '';
  const statusParam = url.searchParams.get('status')?.trim() ?? '';

  const whereClauses: string[] = [];
  const bindings: string[] = [];

  if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    whereClauses.push('s.opened_at >= ? AND s.opened_at <= ?');
    bindings.push(`${dateParam}T00:00:00.000Z`, `${dateParam}T23:59:59.999Z`);
  }

  if (statusParam === 'OPEN' || statusParam === 'CLOSED' || statusParam === 'VERIFIED') {
    whereClauses.push('s.status = ?');
    bindings.push(statusParam);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const listSql = `${BASE_SHIFT_SELECT} ${whereSql} ORDER BY s.id DESC LIMIT 50`;

  const stmt = context.env.DB.prepare(listSql);
  const listResult =
    bindings.length > 0
      ? await stmt.bind(...bindings).all<ShiftRecord>()
      : await stmt.all<ShiftRecord>();

  const activeRow = await context.env.DB.prepare(
    `${BASE_SHIFT_SELECT} WHERE s.user_id = ? AND s.status = 'OPEN' ORDER BY s.id DESC LIMIT 1`
  )
    .bind(auth.user.id)
    .first<ShiftRecord>();

  const activeShift = activeRow ? await computeLiveShiftTotals(context.env.DB, activeRow) : null;

  const shifts = await Promise.all(
    listResult.results.map((row) =>
      activeShift && row.id === activeShift.id
        ? Promise.resolve(activeShift)
        : computeLiveShiftTotals(context.env.DB, row)
    )
  );

  return jsonResponse({ activeShift, shifts }, 200);
};
