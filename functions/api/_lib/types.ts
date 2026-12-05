import type { UserPublic, UserRole } from '../../../src/types/domain';

export interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  active_session_id?: string | null;
}

export type AuthenticatedUser = UserPublic;

export type ApiContext<Params extends Record<string, string> = Record<string, string>> =
  EventContext<Env, keyof Params & string, Record<string, unknown>>;

export function jsonResponse<T>(data: T, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

export function errorResponse(
  message: string,
  status = 400,
  extra?: Record<string, unknown>
): Response {
  return jsonResponse({ error: message, ...(extra ?? {}) }, status);
}
