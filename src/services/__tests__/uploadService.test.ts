import { afterEach, expect, it, vi } from 'vitest';
import { listDocumentsFromBackend } from '../uploadService';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'session-token' }));
afterEach(() => vi.unstubAllGlobals());

it.each([401, 403])('explains sign-in or access failures for status %i', async status => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));
  await expect(listDocumentsFromBackend()).rejects.toThrow(
    'Your sign-in could not be verified or access was denied. Please sign in again, then retry.'
  );
});

it.each([404, 500])('keeps other failures distinct for status %i', async status => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));
  await expect(listDocumentsFromBackend()).rejects.toThrow('Could not load your documents. Please try again.');
});
