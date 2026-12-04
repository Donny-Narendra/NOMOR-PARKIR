import { buildLogoutCookie } from '../_lib/jwt';
import { jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestPost = async (context: ApiContext): Promise<Response> => {
  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': buildLogoutCookie(context.request.url),
  });
};
