import type {
  AppSettingsResponse,
  UpdateAppSettingsPayload,
} from '../../../src/types/domain';
import { requireRoles } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN', 'PENGAWAS', 'PETUGAS']);
  if (!auth.ok) {
    return auth.response;
  }

  const row = await context.env.DB.prepare(
    "SELECT value FROM app_settings WHERE key = 'lost_ticket_fine' LIMIT 1"
  ).first<{ value: string }>();

  const parsed = Number.parseInt(row?.value ?? '0', 10);
  const lostTicketFine = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;

  return jsonResponse<AppSettingsResponse>({ lost_ticket_fine: lostTicketFine }, 200);
};

export const onRequestPut = async (context: ApiContext): Promise<Response> => {
  const auth = await requireRoles(context, ['ADMIN']);
  if (!auth.ok) {
    return auth.response;
  }

  let body: Partial<UpdateAppSettingsPayload>;
  try {
    body = (await context.request.json()) as Partial<UpdateAppSettingsPayload>;
  } catch {
    return errorResponse('Payload JSON tidak valid.', 400);
  }

  if (
    typeof body.lost_ticket_fine !== 'number' ||
    !Number.isFinite(body.lost_ticket_fine) ||
    body.lost_ticket_fine < 0 ||
    body.lost_ticket_fine > 10_000_000
  ) {
    return errorResponse(
      'Denda karcis hilang harus berupa angka 0 sampai 10.000.000.',
      400
    );
  }

  const normalizedFine = Math.trunc(body.lost_ticket_fine);
  const fineValue = String(normalizedFine);

  await context.env.DB.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ('lost_ticket_fine', ?, datetime('now'))
     ON CONFLICT (key) DO UPDATE SET
       value = excluded.value,
       updated_at = datetime('now')
     WHERE app_settings.value != excluded.value`
  )
    .bind(fineValue)
    .run();

  return jsonResponse<AppSettingsResponse>({ lost_ticket_fine: normalizedFine }, 200);
};
