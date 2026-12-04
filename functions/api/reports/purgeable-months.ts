import type { PurgeableMonthItem } from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { jsonResponse, type ApiContext } from '../_lib/types';

interface PurgeableMonthRow {
  billing_month: string;
  detail_rows_count: number | null;
  summary_total_vehicles: number | null;
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  const currentMonth = new Date().toISOString().slice(0, 7);

  const result = await context.env.DB.prepare(
    `WITH summary_months AS (
       SELECT
         billing_month,
         COALESCE(SUM(total_vehicles), 0) AS summary_total_vehicles
       FROM monthly_summaries
       WHERE billing_month < ?
       GROUP BY billing_month
       HAVING COUNT(*) > 0
     ),
     detail_months AS (
       SELECT
         billing_month,
         COUNT(*) AS detail_rows_count
       FROM parking_transactions
       WHERE billing_month < ? AND status != 'PARKED'
       GROUP BY billing_month
       HAVING COUNT(*) > 0
     )
     SELECT
       s.billing_month,
       d.detail_rows_count,
       s.summary_total_vehicles
     FROM summary_months s
     INNER JOIN detail_months d ON d.billing_month = s.billing_month
     ORDER BY s.billing_month DESC`
  )
    .bind(currentMonth, currentMonth)
    .all<PurgeableMonthRow>();

  const items: PurgeableMonthItem[] = result.results.map((row) => ({
    billing_month: row.billing_month,
    detail_rows_count: row.detail_rows_count ?? 0,
    summary_total_vehicles: row.summary_total_vehicles ?? 0,
  }));

  return jsonResponse(items, 200);
};
