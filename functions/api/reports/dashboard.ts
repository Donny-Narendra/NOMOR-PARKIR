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

interface MonthKpiRow {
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
  const currentMonth = new Date().toISOString().slice(0, 7);
  const billingMonth = rawMonth || currentMonth;

  if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
    return errorResponse('Format bulan harus YYYY-MM.', 400);
  }

  const reportYear = billingMonth.slice(0, 4);
  const currentYear = currentMonth.slice(0, 4);
  const isHistoricalMonth = billingMonth < currentMonth;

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

  // 1. Filtered & paginated query clauses strictly for COMPLETED rows in selected billingMonth
  const whereClauses: string[] = ["pt.billing_month = ? AND pt.status = 'COMPLETED'"];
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

  // 2. Historical months strictly read from monthly_summaries (< currentMonth prevents double counting)
  const summariesStmt = context.env.DB.prepare(
    `SELECT
       billing_month,
       COALESCE(SUM(total_cash_amount + total_qris_amount), 0) AS total_revenue,
       COALESCE(SUM(total_vehicles), 0) AS total_vehicles
     FROM monthly_summaries
     WHERE billing_month < ?
     GROUP BY billing_month
     ORDER BY billing_month ASC`
  ).bind(currentMonth);

  // 3. Live current month KPI strictly from COMPLETED rows in parking_transactions
  const liveCurrentKpiStmt = context.env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_total,
       COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS qris_total,
       COUNT(*) AS vehicle_count,
       COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS vip_count
     FROM parking_transactions
     WHERE billing_month = ? AND status = 'COMPLETED'`
  ).bind(currentMonth);

  // 4. Selected month KPI (from monthly_summaries if historical, else COMPLETED parking_transactions)
  const selectedMonthKpiStmt = isHistoricalMonth
    ? context.env.DB.prepare(
        `SELECT
           COALESCE(SUM(total_cash_amount), 0) AS cash_total,
           COALESCE(SUM(total_qris_amount), 0) AS qris_total,
           COALESCE(SUM(total_vehicles), 0) AS vehicle_count,
           COALESCE(SUM(total_vip_count), 0) AS vip_count
         FROM monthly_summaries
         WHERE billing_month = ?`
      ).bind(billingMonth)
    : context.env.DB.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_total,
           COALESCE(SUM(CASE WHEN payment_method = 'QRIS' THEN amount ELSE 0 END), 0) AS qris_total,
           COUNT(*) AS vehicle_count,
           COALESCE(SUM(CASE WHEN payment_method = 'VIP' OR is_vip = 1 THEN 1 ELSE 0 END), 0) AS vip_count
         FROM parking_transactions
         WHERE billing_month = ? AND status = 'COMPLETED'`
      ).bind(billingMonth);

  // 5. Vehicle breakdown for selected month (monthly_summaries for historical, parking_transactions COMPLETED for live)
  const breakdownStmt = isHistoricalMonth
    ? context.env.DB.prepare(
        `SELECT
           vt.id AS vehicle_type_id,
           vt.name AS vehicle_name,
           COALESCE(SUM(ms.total_vehicles), 0) AS unit_count,
           COALESCE(SUM(ms.total_cash_amount + ms.total_qris_amount), 0) AS total_revenue
         FROM vehicle_types vt
         LEFT JOIN monthly_summaries ms
           ON ms.vehicle_type_id = vt.id
           AND ms.billing_month = ?
         GROUP BY vt.id, vt.name
         ORDER BY vt.shortcut_key ASC, vt.id ASC`
      ).bind(billingMonth)
    : context.env.DB.prepare(
        `SELECT
           vt.id AS vehicle_type_id,
           vt.name AS vehicle_name,
           COUNT(pt.id) AS unit_count,
           COALESCE(SUM(pt.amount), 0) AS total_revenue
         FROM vehicle_types vt
         LEFT JOIN parking_transactions pt
           ON pt.vehicle_type_id = vt.id
           AND pt.billing_month = ?
           AND pt.status = 'COMPLETED'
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
       COALESCE(vt.flat_rate, pt.amount, 0) AS flat_rate,
       vt.shortcut_key,
       pt.entry_source,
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
     LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
     WHERE ${whereSql}
     ORDER BY pt.entry_time DESC
     LIMIT ? OFFSET ?`
  ).bind(...bindings, pageSize, offset);

  const vehiclesStmt = context.env.DB.prepare(
    'SELECT id, name, flat_rate, shortcut_key, is_active FROM vehicle_types ORDER BY shortcut_key ASC, id ASC'
  );

  const [
    summariesResult,
    liveCurrentKpiResult,
    selectedKpiResult,
    breakdownResult,
    countResult,
    txResult,
    vehiclesResult,
  ] = (await context.env.DB.batch([
    summariesStmt,
    liveCurrentKpiStmt,
    selectedMonthKpiStmt,
    breakdownStmt,
    countStmt,
    txStmt,
    vehiclesStmt,
  ])) as [
    D1Result<SummaryMonthRow>,
    D1Result<MonthKpiRow>,
    D1Result<MonthKpiRow>,
    D1Result<VehicleBreakdownRow>,
    D1Result<CountRow>,
    D1Result<ParkingTransaction>,
    D1Result<VehicleType>,
  ];

  const liveCurrentRow = liveCurrentKpiResult.results[0];
  const selectedKpiRow = selectedKpiResult.results[0];
  const countRow = countResult.results[0];

  const liveCurrentRevenue =
    (liveCurrentRow?.cash_total ?? 0) + (liveCurrentRow?.qris_total ?? 0);
  const liveCurrentVehicles = liveCurrentRow?.vehicle_count ?? 0;

  // Cumulative = SUM(monthly_summaries < currentMonth) + SUM(parking_transactions for currentMonth COMPLETED)
  const historicalRevenue = summariesResult.results.reduce(
    (sum, row) => sum + (row.total_revenue ?? 0),
    0
  );
  const cumulativeRevenue = historicalRevenue + liveCurrentRevenue;

  // Yearly (reportYear) = SUM(monthly_summaries LIKE 'YYYY-%' < currentMonth) + liveCurrent (if reportYear === currentYear)
  const yearPrefix = `${reportYear}-`;
  const yearlySummaryRows = summariesResult.results.filter((row) =>
    row.billing_month.startsWith(yearPrefix)
  );
  const yearlySummaryRevenue = yearlySummaryRows.reduce(
    (sum, row) => sum + (row.total_revenue ?? 0),
    0
  );
  const yearlySummaryVehicles = yearlySummaryRows.reduce(
    (sum, row) => sum + (row.total_vehicles ?? 0),
    0
  );
  const yearlyRevenue =
    yearlySummaryRevenue + (reportYear === currentYear ? liveCurrentRevenue : 0);
  const yearlyVehicles =
    yearlySummaryVehicles + (reportYear === currentYear ? liveCurrentVehicles : 0);

  const selectedMonthCash = selectedKpiRow?.cash_total ?? 0;
  const selectedMonthQris = selectedKpiRow?.qris_total ?? 0;
  const selectedMonthRevenue = selectedMonthCash + selectedMonthQris;
  const selectedMonthVehicles = selectedKpiRow?.vehicle_count ?? 0;
  const selectedMonthVipCount = selectedKpiRow?.vip_count ?? 0;

  // Monthly Trend combining historical summaries (< currentMonth) + live currentMonth
  const monthlyTrend: MonthlyTrendItem[] = [
    ...summariesResult.results.map((row) => ({
      billing_month: row.billing_month,
      total_revenue: row.total_revenue ?? 0,
      total_vehicles: row.total_vehicles ?? 0,
      source: 'summary' as const,
    })),
    {
      billing_month: currentMonth,
      total_revenue: liveCurrentRevenue,
      total_vehicles: liveCurrentVehicles,
      source: 'live',
    },
  ];

  const vehicleBreakdown: VehicleBreakdownItem[] = breakdownResult.results.map((row) => ({
    vehicle_type_id: row.vehicle_type_id,
    vehicle_name: row.vehicle_name,
    unit_count: row.unit_count ?? 0,
    total_revenue: row.total_revenue ?? 0,
  }));

  const responseBody: DashboardReportResponse = {
    billingMonth,
    currentMonth,
    reportYear,
    kpis: {
      cumulativeRevenue,
      yearlyRevenue,
      yearlyVehicles,
      currentMonthRevenue: selectedMonthRevenue,
      currentMonthCash: selectedMonthCash,
      currentMonthQris: selectedMonthQris,
      currentMonthVehicles: selectedMonthVehicles,
      currentMonthVipCount: selectedMonthVipCount,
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
