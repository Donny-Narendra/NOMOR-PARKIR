import type {
  StorageStatusCounts,
  StorageStatusResponse,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { jsonResponse, type ApiContext } from '../_lib/types';

interface CountRow {
  cnt: number | null;
}

interface PageCountRow {
  page_count?: number | null;
}

interface PageSizeRow {
  page_size?: number | null;
}

const MAX_LIMIT_MB = 500;

async function resolveDbSizeBytes(
  db: D1Database,
  sizeAfterCandidate: unknown
): Promise<number> {
  if (
    typeof sizeAfterCandidate === 'number' &&
    Number.isFinite(sizeAfterCandidate) &&
    sizeAfterCandidate > 0
  ) {
    return sizeAfterCandidate;
  }

  try {
    const [pageCountRow, pageSizeRow] = await Promise.all([
      db.prepare('PRAGMA page_count').first<PageCountRow>(),
      db.prepare('PRAGMA page_size').first<PageSizeRow>(),
    ]);
    const pageCount =
      typeof pageCountRow?.page_count === 'number' ? pageCountRow.page_count : 0;
    const pageSize =
      typeof pageSizeRow?.page_size === 'number' ? pageSizeRow.page_size : 0;
    const computed = pageCount * pageSize;
    return Number.isFinite(computed) && computed > 0 ? computed : 0;
  } catch {
    return 0;
  }
}

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  const currentMonth = new Date().toISOString().slice(0, 7);

  const batchResults = await context.env.DB.batch<CountRow>([
    context.env.DB.prepare('SELECT COUNT(*) AS cnt FROM parking_transactions'),
    context.env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM parking_transactions WHERE billing_month = ?'
    ).bind(currentMonth),
    context.env.DB.prepare(
      `SELECT COUNT(*) AS cnt
       FROM parking_transactions pt
       WHERE pt.billing_month < ?
         AND pt.status != 'PARKED'
         AND EXISTS (
           SELECT 1
           FROM monthly_summaries ms
           WHERE ms.billing_month = pt.billing_month
         )`
    ).bind(currentMonth),
    context.env.DB.prepare('SELECT COUNT(*) AS cnt FROM monthly_summaries'),
    context.env.DB.prepare('SELECT COUNT(*) AS cnt FROM shifts'),
  ]);

  const getCount = (index: number): number => {
    const row = batchResults[index]?.results[0];
    return typeof row?.cnt === 'number' ? row.cnt : 0;
  };

  const counts: StorageStatusCounts = {
    total_transactions: getCount(0),
    current_month_transactions: getCount(1),
    purgeable_old_transactions: getCount(2),
    monthly_summaries: getCount(3),
    shifts: getCount(4),
  };

  let sizeAfterCandidate: unknown = undefined;
  for (const res of batchResults) {
    const candidate = res.meta?.size_after;
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      sizeAfterCandidate = candidate;
    }
  }

  const dbSizeBytes = await resolveDbSizeBytes(context.env.DB, sizeAfterCandidate);
  const dbSizeMb = Number((dbSizeBytes / (1024 * 1024)).toFixed(2));
  const usagePercent = Number(
    Math.min(100, (dbSizeMb / MAX_LIMIT_MB) * 100).toFixed(2)
  );

  const responseBody: StorageStatusResponse = {
    db_size_bytes: dbSizeBytes,
    db_size_mb: dbSizeMb,
    max_limit_mb: MAX_LIMIT_MB,
    usage_percent: usagePercent,
    counts,
  };

  return jsonResponse<StorageStatusResponse>(responseBody, 200);
};
