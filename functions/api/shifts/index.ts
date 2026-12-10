import type { ShiftRecord } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { jsonResponse, type ApiContext } from '../_lib/types';

interface ShiftTotalsRow {
  exit_shift_id?: number;
  cash_total: number | null;
  qris_total: number | null;
  vip_total: number | null;
}

interface ShiftExceptionCountsRow {
  shift_id: number;
  cancelled_count: number | null;
  pending_review_count: number | null;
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
    0 AS cancelled_count,
    0 AS pending_review_count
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
  const activeOnlyParam = url.searchParams.get('active_only')?.trim() ?? '';
  const activeOnly = activeOnlyParam === '1' || activeOnlyParam === 'true';

  const activeStmt = context.env.DB.prepare(
    `${BASE_SHIFT_SELECT} WHERE s.user_id = ? AND s.status = 'OPEN' ORDER BY s.id DESC LIMIT 1`
  ).bind(auth.user.id);

  if (activeOnly) {
    const activeRow = await activeStmt.first<ShiftRecord>();
    if (!activeRow) {
      return jsonResponse({ activeShift: null, shifts: [] }, 200);
    }

    const [totalsResult, exceptionResult] = await context.env.DB.batch([
      context.env.DB.prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_total,
          COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS qris_total,
          COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS vip_total
         FROM parking_transactions
         WHERE exit_shift_id = ? AND status = 'COMPLETED'`
      ).bind(activeRow.id),
      context.env.DB.prepare(
        `SELECT
          shift_id,
          COALESCE(SUM(CASE WHEN action_type = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelled_count,
          COALESCE(SUM(CASE WHEN review_status = 'PENDING_REVIEW' THEN 1 ELSE 0 END), 0) AS pending_review_count
         FROM exception_audit_logs
         WHERE shift_id = ?
         GROUP BY shift_id`
      ).bind(activeRow.id),
    ]);

    const totals = (totalsResult?.results?.[0] as ShiftTotalsRow | undefined) ?? null;
    const exc = (exceptionResult?.results?.[0] as ShiftExceptionCountsRow | undefined) ?? null;

    const activeShift: ShiftRecord = {
      ...activeRow,
      expected_cash: activeRow.opening_cash + (totals?.cash_total ?? 0),
      expected_qris: totals?.qris_total ?? 0,
      vip_count: totals?.vip_total ?? 0,
      cancelled_count: exc?.cancelled_count ?? 0,
      pending_review_count: exc?.pending_review_count ?? 0,
    };

    return jsonResponse({ activeShift, shifts: [] }, 200);
  }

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

  const listBaseStmt = context.env.DB.prepare(listSql);
  const listStmt = bindings.length > 0 ? listBaseStmt.bind(...bindings) : listBaseStmt;

  const [listBatchRes, activeBatchRes] = await context.env.DB.batch([listStmt, activeStmt]);
  const rawShifts = (listBatchRes?.results ?? []) as ShiftRecord[];
  const activeRow = ((activeBatchRes?.results ?? [])[0] as ShiftRecord | undefined) ?? null;

  // Deduplicate shift IDs across list + activeRow for single-pass exception counts & live OPEN totals (zero N+1)
  const allShiftIdsSet = new Set<number>();
  const openShiftIdsSet = new Set<number>();

  for (const row of rawShifts) {
    if (typeof row.id === 'number') {
      allShiftIdsSet.add(row.id);
      if (row.status === 'OPEN') {
        openShiftIdsSet.add(row.id);
      }
    }
  }
  if (activeRow && typeof activeRow.id === 'number') {
    allShiftIdsSet.add(activeRow.id);
    if (activeRow.status === 'OPEN') {
      openShiftIdsSet.add(activeRow.id);
    }
  }

  const allShiftIds = Array.from(allShiftIdsSet);
  const openShiftIds = Array.from(openShiftIdsSet);

  const exceptionMap = new Map<number, { cancelled_count: number; pending_review_count: number }>();
  const liveTotalsMap = new Map<number, { cash_total: number; qris_total: number; vip_total: number }>();

  const enrichmentStmts: D1PreparedStatement[] = [];
  let hasExceptionQuery = false;
  let hasLiveTotalsQuery = false;

  if (allShiftIds.length > 0) {
    hasExceptionQuery = true;
    const placeholders = allShiftIds.map(() => '?').join(', ');
    enrichmentStmts.push(
      context.env.DB.prepare(
        `SELECT
          shift_id,
          COALESCE(SUM(CASE WHEN action_type = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelled_count,
          COALESCE(SUM(CASE WHEN review_status = 'PENDING_REVIEW' THEN 1 ELSE 0 END), 0) AS pending_review_count
         FROM exception_audit_logs
         WHERE shift_id IN (${placeholders})
         GROUP BY shift_id`
      ).bind(...allShiftIds)
    );
  }

  if (openShiftIds.length > 0) {
    hasLiveTotalsQuery = true;
    const placeholders = openShiftIds.map(() => '?').join(', ');
    enrichmentStmts.push(
      context.env.DB.prepare(
        `SELECT
          exit_shift_id,
          COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_total,
          COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS qris_total,
          COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS vip_total
         FROM parking_transactions
         WHERE exit_shift_id IN (${placeholders}) AND status = 'COMPLETED'
         GROUP BY exit_shift_id`
      ).bind(...openShiftIds)
    );
  }

  if (enrichmentStmts.length > 0) {
    const enrichResults = await context.env.DB.batch(enrichmentStmts);
    let idx = 0;

    if (hasExceptionQuery) {
      const excRows = (enrichResults[idx]?.results ?? []) as ShiftExceptionCountsRow[];
      for (const r of excRows) {
        exceptionMap.set(r.shift_id, {
          cancelled_count: r.cancelled_count ?? 0,
          pending_review_count: r.pending_review_count ?? 0,
        });
      }
      idx++;
    }

    if (hasLiveTotalsQuery) {
      const totRows = (enrichResults[idx]?.results ?? []) as ShiftTotalsRow[];
      for (const r of totRows) {
        if (typeof r.exit_shift_id === 'number') {
          liveTotalsMap.set(r.exit_shift_id, {
            cash_total: r.cash_total ?? 0,
            qris_total: r.qris_total ?? 0,
            vip_total: r.vip_total ?? 0,
          });
        }
      }
    }
  }

  const enrichShift = (row: ShiftRecord): ShiftRecord => {
    const numericId = typeof row.id === 'number' ? row.id : -1;
    const exc = exceptionMap.get(numericId);
    const live = row.status === 'OPEN' ? liveTotalsMap.get(numericId) : undefined;
    return {
      ...row,
      expected_cash: row.status === 'OPEN' ? row.opening_cash + (live?.cash_total ?? 0) : row.expected_cash,
      expected_qris: row.status === 'OPEN' ? (live?.qris_total ?? 0) : row.expected_qris,
      vip_count: row.status === 'OPEN' ? (live?.vip_total ?? 0) : row.vip_count,
      cancelled_count: exc?.cancelled_count ?? 0,
      pending_review_count: exc?.pending_review_count ?? 0,
    };
  };

  const activeShift = activeRow ? enrichShift(activeRow) : null;
  const shifts = rawShifts.map(enrichShift);

  return jsonResponse({ activeShift, shifts }, 200);
};
