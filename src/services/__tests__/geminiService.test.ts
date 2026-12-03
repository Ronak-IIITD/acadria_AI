import { afterEach, expect, it, vi } from 'vitest';
import { getAiResponse, getAiSummary } from '../geminiService';
import { generateSummary } from '../studyToolsService';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'session-token' }));
vi.mock('../studyToolsService', () => ({ generateSummary: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it('sends selected backend document IDs with the authenticated chat request', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [], sources: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Explain plants', [{ id: 'server-id', name: 'notes.txt', type: 'TXT', content: '', size: 1 }], false);
  const [, request] = fetch.mock.calls[0];
  expect(request.headers.Authorization).toBe('Bearer session-token');
  expect(JSON.parse(request.body).document_ids).toEqual(['server-id']);
});

it('summarizes indexed documents without posting their entire text to chat', async () => {
  vi.mocked(generateSummary).mockResolvedValue({ id: 's', documentId: 'server-id', content: 'Summary', mode: 'detailed', generatedAt: new Date() });
  const result = await getAiSummary('document', { id: 'server-id', name: 'notes.txt', type: 'TXT', content: '', size: 10000 });
  expect(generateSummary).toHaveBeenCalledWith('server-id', 'detailed');
  expect(result.blocks[0].value).toBe('Summary');
});
