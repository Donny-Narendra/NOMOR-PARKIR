import type {
  ExceptionActionType,
  ExceptionAuditLogItem,
  ExceptionAuditSummary,
  ExceptionReviewStatus,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

function getCurrentBillingMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function isActionType(val: string | null): val is ExceptionActionType {
  return (
    val === 'CANCELLED' ||
    val === 'VIP' ||
    val === 'LOST_TICKET' ||
    val === 'DOWNGRADE' ||
    val === 'GATE_OVERRIDE'
  );
}

function isReviewStatus(val: string | null): val is ExceptionReviewStatus {
  return val === 'PENDING_REVIEW' || val === 'APPROVED' || val === 'FLAGGED';
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(context.request.url);
  const rawMonth = url.searchParams.get('billing_month')?.trim() || getCurrentBillingMonth();
  if (!/^\d{4}-\d{2}$/.test(rawMonth)) {
    return errorResponse('Format billing_month harus YYYY-MM.', 400);
  }

  const rawActionType = url.searchParams.get('action_type')?.trim() ?? 'ALL';
  const rawReviewStatus = url.searchParams.get('review_status')?.trim() ?? 'ALL';
  const rawShiftId = url.searchParams.get('shift_id')?.trim() ?? '';

  const pageParam = Number(url.searchParams.get('page') ?? '1');
  const limitParam = Number(url.searchParams.get('limit') ?? '20');
  const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;
  const limit =
    Number.isFinite(limitParam) && limitParam >= 1
      ? Math.min(50, Math.floor(limitParam))
      : 20;
  const offset = (page - 1) * limit;

  // Leading predicate is always billing_month so SQLite uses idx_audit_month_type
  const whereClauses: string[] = ['billing_month = ?'];
  const bindings: Array<string | number> = [rawMonth];

  if (rawActionType !== 'ALL') {
    if (!isActionType(rawActionType)) {
      return errorResponse(
        'action_type harus ALL, CANCELLED, VIP, LOST_TICKET, DOWNGRADE, atau GATE_OVERRIDE.',
        400
      );
    }
    whereClauses.push('action_type = ?');
    bindings.push(rawActionType);
  }

  if (rawReviewStatus !== 'ALL') {
    if (!isReviewStatus(rawReviewStatus)) {
      return errorResponse(
        'review_status harus ALL, PENDING_REVIEW, APPROVED, atau FLAGGED.',
        400
      );
    }
    whereClauses.push('review_status = ?');
    bindings.push(rawReviewStatus);
  }

  let parsedShiftId: number | null = null;
  if (rawShiftId.length > 0) {
    const n = Number(rawShiftId);
    if (!Number.isInteger(n) || n <= 0) {
      return errorResponse('shift_id harus berupa bilangan bulat positif.', 400);
    }
    parsedShiftId = n;
    whereClauses.push('shift_id = ?');
    bindings.push(n);
  }

  const whereSql = `WHERE ${whereClauses.join(' AND ')}`;

  const listSql = `
    SELECT
      id,
      transaction_id,
      ticket_number,
      plate_number,
      vehicle_type_name,
      normal_rate,
      action_type,
      reason_category,
      reason_notes,
      shift_id,
      actor_user_id,
      actor_name,
      review_status,
      reviewed_by,
      reviewed_by_name,
      reviewed_at,
      review_notes,
      billing_month,
      created_at
    FROM exception_audit_logs
    ${whereSql}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `;

  const countSql = `SELECT COUNT(*) AS total FROM exception_audit_logs ${whereSql}`;

  const summaryClauses: string[] = ['billing_month = ?'];
  const summaryBindings: Array<string | number> = [rawMonth];
  if (parsedShiftId !== null) {
    summaryClauses.push('shift_id = ?');
    summaryBindings.push(parsedShiftId);
  }
  const summarySql = `
    SELECT
      COALESCE(SUM(CASE WHEN action_type = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelled_count,
      COALESCE(SUM(CASE WHEN action_type = 'CANCELLED' THEN normal_rate ELSE 0 END), 0) AS cancelled_amount,
      COALESCE(SUM(CASE WHEN action_type = 'VIP' THEN 1 ELSE 0 END), 0) AS vip_count,
      COALESCE(SUM(CASE WHEN action_type = 'VIP' THEN normal_rate ELSE 0 END), 0) AS vip_amount,
      COALESCE(SUM(CASE WHEN review_status = 'PENDING_REVIEW' THEN 1 ELSE 0 END), 0) AS pending_review_count,
      COALESCE(SUM(CASE WHEN action_type = 'LOST_TICKET' THEN 1 ELSE 0 END), 0) AS lost_ticket_count,
      COALESCE(SUM(CASE WHEN action_type = 'LOST_TICKET' THEN normal_rate ELSE 0 END), 0) AS lost_ticket_amount,
      COALESCE(SUM(CASE WHEN action_type = 'DOWNGRADE' THEN 1 ELSE 0 END), 0) AS downgrade_count,
      COALESCE(SUM(CASE WHEN action_type = 'DOWNGRADE' THEN normal_rate ELSE 0 END), 0) AS downgrade_amount,
      COALESCE(SUM(CASE WHEN action_type = 'GATE_OVERRIDE' THEN 1 ELSE 0 END), 0) AS gate_override_count
    FROM exception_audit_logs
    WHERE ${summaryClauses.join(' AND ')}
  `;

  const [listResult, countResult, summaryResult] = await context.env.DB.batch([
    context.env.DB.prepare(listSql).bind(...bindings, limit, offset),
    context.env.DB.prepare(countSql).bind(...bindings),
    context.env.DB.prepare(summarySql).bind(...summaryBindings),
  ]);

  const items = (listResult?.results ?? []) as ExceptionAuditLogItem[];
  const totalRow = (countResult?.results?.[0] ?? { total: 0 }) as { total: number };
  const summaryRow = (summaryResult?.results?.[0] ?? {
    cancelled_count: 0,
    cancelled_amount: 0,
    vip_count: 0,
    vip_amount: 0,
    pending_review_count: 0,
    lost_ticket_count: 0,
    lost_ticket_amount: 0,
    downgrade_count: 0,
    downgrade_amount: 0,
    gate_override_count: 0,
  }) as ExceptionAuditSummary;

  return jsonResponse(
    {
      items,
      total: Number(totalRow.total ?? 0),
      page,
      limit,
      summary: {
        cancelled_count: Number(summaryRow.cancelled_count ?? 0),
        cancelled_amount: Number(summaryRow.cancelled_amount ?? 0),
        vip_count: Number(summaryRow.vip_count ?? 0),
        vip_amount: Number(summaryRow.vip_amount ?? 0),
        pending_review_count: Number(summaryRow.pending_review_count ?? 0),
        lost_ticket_count: Number(summaryRow.lost_ticket_count ?? 0),
        lost_ticket_amount: Number(summaryRow.lost_ticket_amount ?? 0),
        downgrade_count: Number(summaryRow.downgrade_count ?? 0),
        downgrade_amount: Number(summaryRow.downgrade_amount ?? 0),
        gate_override_count: Number(summaryRow.gate_override_count ?? 0),
      },
    },
    200
  );
};
