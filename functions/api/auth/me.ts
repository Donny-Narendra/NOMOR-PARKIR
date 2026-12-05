import { authenticateRequest } from '../_lib/auth-middleware';
import { jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const auth = await authenticateRequest(context);
  if (!auth.ok) {
    return auth.response;
  }

  return jsonResponse({ user: auth.user }, 200);
};
