import type { RollupPayload, RollupResponse } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

const D1_MAX_BATCH_STATEMENTS = 30;

interface RollupAggregateRow {
  vehicle_type_id: number;
  total_vehicles: number | null;
  total_cash_count: number | null;
  total_cash_amount: number | null;
  total_qris_count: number | null;
  total_qris_amount: number | null;
  total_vip_count: number | null;
}

interface SummaryCountRow {
  summary_rows: number | null;
}

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<RollupPayload>;
  try {
    body = (await context.request.json()) as Partial<RollupPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  const billingMonth =
    typeof body.billing_month === 'string' ? body.billing_month.trim() : '';
  if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
    return errorResponse('Format billing_month harus YYYY-MM.', 400);
  }

  const purgeTransactions = body.purge_transactions === true;
  const currentMonth = new Date().toISOString().slice(0, 7);
  if (purgeTransactions && billingMonth >= currentMonth) {
    return errorResponse(
      'Penghapusan transaksi lama hanya diperbolehkan untuk bulan sebelum bulan berjalan.',
      400
    );
  }

  const aggregates = await context.env.DB.prepare(
    `SELECT
       vehicle_type_id,
       COUNT(*) AS total_vehicles,
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN 1 ELSE 0 END), 0) AS total_cash_count,
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS total_cash_amount,
       COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN 1 ELSE 0 END), 0) AS total_qris_count,
       COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS total_qris_amount,
       COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS total_vip_count
     FROM parking_transactions
     WHERE billing_month = ? AND status = 'COMPLETED'
     GROUP BY vehicle_type_id`
  )
    .bind(billingMonth)
    .all<RollupAggregateRow>();

  const closedAt = new Date().toISOString();
  let totalVehicles = 0;
  let totalRevenue = 0;
  const statements: D1PreparedStatement[] = [];

  for (const row of aggregates.results) {
    const vehicles = row.total_vehicles ?? 0;
    const cashCount = row.total_cash_count ?? 0;
    const cashAmount = row.total_cash_amount ?? 0;
    const qrisCount = row.total_qris_count ?? 0;
    const qrisAmount = row.total_qris_amount ?? 0;
    const vipCount = row.total_vip_count ?? 0;

    totalVehicles += vehicles;
    totalRevenue += cashAmount + qrisAmount;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO monthly_summaries (
           billing_month, vehicle_type_id, total_vehicles,
           total_cash_count, total_cash_amount,
           total_qris_count, total_qris_amount,
           total_vip_count, closed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (billing_month, vehicle_type_id) DO UPDATE SET
           total_vehicles = excluded.total_vehicles,
           total_cash_count = excluded.total_cash_count,
           total_cash_amount = excluded.total_cash_amount,
           total_qris_count = excluded.total_qris_count,
           total_qris_amount = excluded.total_qris_amount,
           total_vip_count = excluded.total_vip_count,
           closed_at = excluded.closed_at
         WHERE monthly_summaries.total_vehicles != excluded.total_vehicles
            OR monthly_summaries.total_cash_count != excluded.total_cash_count
            OR monthly_summaries.total_cash_amount != excluded.total_cash_amount
            OR monthly_summaries.total_qris_count != excluded.total_qris_count
            OR monthly_summaries.total_qris_amount != excluded.total_qris_amount
            OR monthly_summaries.total_vip_count != excluded.total_vip_count`
      ).bind(
        billingMonth,
        row.vehicle_type_id,
        vehicles,
        cashCount,
        cashAmount,
        qrisCount,
        qrisAmount,
        vipCount,
        closedAt
      )
    );
  }

  for (let start = 0; start < statements.length; start += D1_MAX_BATCH_STATEMENTS) {
    const chunk = statements.slice(start, start + D1_MAX_BATCH_STATEMENTS);
    await context.env.DB.batch(chunk);
  }

  let purgedTransactions = 0;
  if (purgeTransactions) {
    // Only purge old non-parked transaction details after verifying monthly_summaries rows exist
    const confirmRow = await context.env.DB.prepare(
      'SELECT COUNT(*) AS summary_rows FROM monthly_summaries WHERE billing_month = ?'
    )
      .bind(billingMonth)
      .first<SummaryCountRow>();

    if ((confirmRow?.summary_rows ?? 0) > 0) {
      const deleteResult = await context.env.DB.prepare(
        "DELETE FROM parking_transactions WHERE billing_month = ? AND status != 'PARKED'"
      )
        .bind(billingMonth)
        .run();
      purgedTransactions = deleteResult.meta.changes ?? 0;
    }
  }

  const responseBody: RollupResponse = {
    billing_month: billingMonth,
    upserted_rows: aggregates.results.length,
    total_vehicles: totalVehicles,
    total_revenue: totalRevenue,
    purged_transactions: purgedTransactions,
    closed_at: closedAt,
  };

  return jsonResponse(responseBody, 200);
};
