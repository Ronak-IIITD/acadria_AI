import type { User } from '../types';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

export async function verifyAdminSession(sessionToken: string, signal: AbortSignal): Promise<User | null> {
  const response = await fetch(`${BACKEND_URL}/api/admin/verify`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
    signal,
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (data.is_admin !== true || typeof data.email !== 'string') return null;
  return {
    name: 'Administrator',
    email: data.email,
    uid: 'admin',
    isAdmin: true,
    plan: 'admin',
    privileges: Array.isArray(data.privileges) ? data.privileges.filter((value: unknown) => typeof value === 'string') : [],
  };
}
