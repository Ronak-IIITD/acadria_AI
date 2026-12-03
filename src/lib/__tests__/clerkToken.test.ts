import { expect, it, vi } from 'vitest';
import { getClerkToken } from '../clerkToken';

it('falls back to the session token when the Convex template lookup rejects', async () => {
  const getter = vi.fn().mockRejectedValueOnce(new Error('Template not found')).mockResolvedValueOnce('session-token');
  expect(await getClerkToken(getter)).toBe('session-token');
  expect(getter).toHaveBeenLastCalledWith({ skipCache: true });
});
