import { getAuthenticatedUser } from '../_lib/auth-middleware';
import { errorResponse, jsonResponse, type ApiContext } from '../_lib/types';

export const onRequestGet = async (context: ApiContext): Promise<Response> => {
  const user = await getAuthenticatedUser(context);
  if (!user) {
    return errorResponse('Belum login.', 401);
  }

  return jsonResponse({ user }, 200);
};
