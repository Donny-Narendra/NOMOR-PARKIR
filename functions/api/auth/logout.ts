import {
  buildLogoutCookie,
  parseCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../_lib/jwt';
import { jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  const token = parseCookie(context.request.headers.get('Cookie'), SESSION_COOKIE_NAME);
  if (token) {
    const claims = await verifySessionToken(token, context.env.JWT_SECRET);
    if (claims) {
      const userId = Number.parseInt(claims.sub, 10);
      if (Number.isFinite(userId)) {
        await context.env.DB.prepare(
          'UPDATE users SET active_session_id = NULL WHERE id = ? AND active_session_id = ?'
        )
          .bind(userId, claims.sid)
          .run();
      }
    }
  }

  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': buildLogoutCookie(context.request.url),
  });
};
