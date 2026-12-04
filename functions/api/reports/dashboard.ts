import type {
  DashboardReportResponse,
  MonthlyTrendItem,
  ParkingTransaction,
  PaymentMethod,
  VehicleBreakdownItem,
  VehicleType,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

interface SummaryMonthRow {
  billing_month: string;
  total_revenue: number | null;
  total_vehicles: number | null;
}

interface CurrentMonthKpiRow {
  cash_total: number | null;
  qris_total: number | null;
  vehicle_count: number | null;
  vip_count: number | null;
}

interface VehicleBreakdownRow {
  vehicle_type_id: number;
  vehicle_name: string;
  unit_count: number | null;
  total_revenue: number | null;
}

interface CountRow {
  total: number | null;
}

function isValidPaymentMethod(val: string): val is PaymentMethod {
  return val === 'CASH' || val === 'QRIS' || val === 'VIP';
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(context.request.url);
  const rawMonth = url.searchParams.get('month')?.trim() ?? '';
  const defaultMonth = new Date().toISOString().slice(0, 7);
  const billingMonth = rawMonth || defaultMonth;

  if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
    return errorResponse('Format bulan harus YYYY-MM.', 400);
  }

  const q = url.searchParams.get('q')?.trim() ?? '';
  const rawVehicleId = url.searchParams.get('vehicle_type_id')?.trim() ?? '';
  const vehicleTypeId = rawVehicleId ? Number.parseInt(rawVehicleId, 10) : 0;
  const rawMethod = url.searchParams.get('payment_method')?.trim() ?? '';
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
  const pageSize = Math.min(
    50,
    Math.max(1, Number.parseInt(url.searchParams.get('pageSize') ?? '20', 10) || 20)
  );
  const offset = (page - 1) * pageSize;

  // 1. Filtered & paginated query clauses for billingMonth
  const whereClauses: string[] = ["pt.billing_month = ? AND pt.status != 'CANCELLED'"];
  const bindings: (string | number)[] = [billingMonth];

  if (q.length > 0) {
    const upper = q.toUpperCase();
    const upperEnd = `${upper}\uffff`;
    whereClauses.push(
      '((pt.ticket_number >= ? AND pt.ticket_number < ?) OR (pt.plate_number >= ? AND pt.plate_number < ?))'
    );
    bindings.push(upper, upperEnd, upper, upperEnd);
  }

  if (Number.isFinite(vehicleTypeId) && vehicleTypeId > 0) {
    whereClauses.push('pt.vehicle_type_id = ?');
    bindings.push(vehicleTypeId);
  }

  if (rawMethod && isValidPaymentMethod(rawMethod)) {
    whereClauses.push('pt.payment_method = ?');
    bindings.push(rawMethod);
  }

  const whereSql = whereClauses.join(' AND ');

  const summariesStmt = context.env.DB.prepare(
    `SELECT
       billing_month,
       COALESCE(SUM(total_cash_amount + total_qris_amount), 0) AS total_revenue,
       COALESCE(SUM(total_vehicles), 0) AS total_vehicles
     FROM monthly_summaries
     WHERE billing_month != ?
     GROUP BY billing_month
     ORDER BY billing_month ASC`
  ).bind(billingMonth);

  const liveKpiStmt = context.env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'COMPLETED' AND payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_total,
       COALESCE(SUM(CASE WHEN status = 'COMPLETED' AND payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS qris_total,
       COUNT(*) AS vehicle_count,
       COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS vip_count
     FROM parking_transactions
     WHERE billing_month = ? AND status != 'CANCELLED'`
  ).bind(billingMonth);

  const breakdownStmt = context.env.DB.prepare(
    `SELECT
       vt.id AS vehicle_type_id,
       vt.name AS vehicle_name,
       COUNT(pt.id) AS unit_count,
       COALESCE(SUM(CASE WHEN pt.status = 'COMPLETED' THEN pt.amount ELSE 0 END), 0) AS total_revenue
     FROM vehicle_types vt
     LEFT JOIN parking_transactions pt
       ON pt.vehicle_type_id = vt.id
       AND pt.billing_month = ?
       AND pt.status != 'CANCELLED'
     GROUP BY vt.id, vt.name
     ORDER BY vt.shortcut_key ASC, vt.id ASC`
  ).bind(billingMonth);

  const countStmt = context.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM parking_transactions pt WHERE ${whereSql}`
  ).bind(...bindings);

  const txStmt = context.env.DB.prepare(
    `SELECT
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
     WHERE ${whereSql}
     ORDER BY pt.entry_time DESC
     LIMIT ? OFFSET ?`
  ).bind(...bindings, pageSize, offset);

  const vehiclesStmt = context.env.DB.prepare(
    'SELECT id, name, flat_rate, shortcut_key, is_active FROM vehicle_types ORDER BY shortcut_key ASC, id ASC'
  );

  const [
    summariesResult,
    liveKpiResult,
    breakdownResult,
    countResult,
    txResult,
    vehiclesResult,
  ] = (await context.env.DB.batch([
    summariesStmt,
    liveKpiStmt,
    breakdownStmt,
    countStmt,
    txStmt,
    vehiclesStmt,
  ])) as [
    D1Result<SummaryMonthRow>,
    D1Result<CurrentMonthKpiRow>,
    D1Result<VehicleBreakdownRow>,
    D1Result<CountRow>,
    D1Result<ParkingTransaction>,
    D1Result<VehicleType>,
  ];

  const liveKpiRow = liveKpiResult.results[0];
  const countRow = countResult.results[0];

  const historicalRevenue = summariesResult.results.reduce(
    (sum, row) => sum + (row.total_revenue ?? 0),
    0
  );

  const currentMonthCash = liveKpiRow?.cash_total ?? 0;
  const currentMonthQris = liveKpiRow?.qris_total ?? 0;
  const currentMonthRevenue = currentMonthCash + currentMonthQris;
  const currentMonthVehicles = liveKpiRow?.vehicle_count ?? 0;
  const currentMonthVipCount = liveKpiRow?.vip_count ?? 0;

  // 3. Monthly Trend combining summaries + current live month
  const monthlyTrend: MonthlyTrendItem[] = [
    ...summariesResult.results.map((row) => ({
      billing_month: row.billing_month,
      total_revenue: row.total_revenue ?? 0,
      total_vehicles: row.total_vehicles ?? 0,
      source: 'summary' as const,
    })),
    {
      billing_month: billingMonth,
      total_revenue: currentMonthRevenue,
      total_vehicles: currentMonthVehicles,
      source: 'live',
    },
  ];

  // 4. Vehicle Breakdown for current billingMonth
  const vehicleBreakdown: VehicleBreakdownItem[] = breakdownResult.results.map((row) => ({
    vehicle_type_id: row.vehicle_type_id,
    vehicle_name: row.vehicle_name,
    unit_count: row.unit_count ?? 0,
    total_revenue: row.total_revenue ?? 0,
  }));

  const responseBody: DashboardReportResponse = {
    billingMonth,
    kpis: {
      cumulativeRevenue: historicalRevenue + currentMonthRevenue,
      currentMonthRevenue,
      currentMonthCash,
      currentMonthQris,
      currentMonthVehicles,
      currentMonthVipCount,
    },
    monthlyTrend,
    vehicleBreakdown,
    transactions: {
      items: txResult.results,
      total: countRow?.total ?? 0,
      page,
      pageSize,
    },
    vehicles: vehiclesResult.results,
  };

  return jsonResponse(responseBody, 200);
};
