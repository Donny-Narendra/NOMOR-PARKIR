import type {
  ExportMonthResponse,
  ExportMonthSummaryItem,
  ExportMonthTransactionRow,
  ParkingStatus,
  PaymentMethod,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

interface SummaryDbRow {
  vehicle_type_id: number;
  vehicle_name: string | null;
  total_vehicles: number | null;
  total_cash_count: number | null;
  total_cash_amount: number | null;
  total_qris_count: number | null;
  total_qris_amount: number | null;
  total_vip_count: number | null;
  closed_at: string;
}

interface TransactionDbRow {
  ticket_number: string;
  plate_number: string;
  vehicle_name: string | null;
  entry_time: string;
  exit_time: string | null;
  status: ParkingStatus;
  payment_method: PaymentMethod | null;
  amount: number | null;
  is_vip: number | null;
  vip_reason: string | null;
  entry_shift_id: number;
  exit_shift_id: number | null;
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(context.request.url);
  const billingMonth = (url.searchParams.get('billing_month') ?? '').trim();

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) {
    return errorResponse('Format billing_month harus YYYY-MM.', 400);
  }

  const [summariesResult, rowsResult] = await Promise.all([
    context.env.DB.prepare(
      `SELECT
         ms.vehicle_type_id,
         vt.name AS vehicle_name,
         ms.total_vehicles,
         ms.total_cash_count,
         ms.total_cash_amount,
         ms.total_qris_count,
         ms.total_qris_amount,
         ms.total_vip_count,
         ms.closed_at
       FROM monthly_summaries ms
       LEFT JOIN vehicle_types vt ON vt.id = ms.vehicle_type_id
       WHERE ms.billing_month = ?
       ORDER BY ms.vehicle_type_id ASC`
    )
      .bind(billingMonth)
      .all<SummaryDbRow>(),
    context.env.DB.prepare(
      `SELECT
         pt.ticket_number,
         pt.plate_number,
         vt.name AS vehicle_name,
         pt.entry_time,
         pt.exit_time,
         pt.status,
         pt.payment_method,
         pt.amount,
         pt.is_vip,
         pt.vip_reason,
         pt.entry_shift_id,
         pt.exit_shift_id
       FROM parking_transactions pt
       LEFT JOIN vehicle_types vt ON vt.id = pt.vehicle_type_id
       WHERE pt.billing_month = ? AND pt.status != 'PARKED'
       ORDER BY pt.entry_time ASC`
    )
      .bind(billingMonth)
      .all<TransactionDbRow>(),
  ]);

  const summaries: ExportMonthSummaryItem[] = summariesResult.results.map((row) => {
    const cashAmount = row.total_cash_amount ?? 0;
    const qrisAmount = row.total_qris_amount ?? 0;
    return {
      vehicle_type_id: row.vehicle_type_id,
      vehicle_name: row.vehicle_name ?? `Jenis #${row.vehicle_type_id}`,
      total_vehicles: row.total_vehicles ?? 0,
      total_cash_count: row.total_cash_count ?? 0,
      total_cash_amount: cashAmount,
      total_qris_count: row.total_qris_count ?? 0,
      total_qris_amount: qrisAmount,
      total_vip_count: row.total_vip_count ?? 0,
      total_revenue: cashAmount + qrisAmount,
      closed_at: row.closed_at,
    };
  });

  const rows: ExportMonthTransactionRow[] = rowsResult.results.map((row) => ({
    ticket_number: row.ticket_number,
    plate_number: row.plate_number,
    vehicle_name: row.vehicle_name ?? 'Tidak Diketahui',
    entry_time: row.entry_time,
    exit_time: row.exit_time,
    status: row.status,
    payment_method: row.payment_method,
    amount: row.amount ?? 0,
    is_vip: row.is_vip ?? 0,
    vip_reason: row.vip_reason,
    entry_shift_id: row.entry_shift_id,
    exit_shift_id: row.exit_shift_id,
  }));

  const responseBody: ExportMonthResponse = {
    billing_month: billingMonth,
    total_rows: rows.length,
    summaries,
    rows,
  };

  return jsonResponse(responseBody, 200);
};
