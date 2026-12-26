import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getAiResponse, getAiSummary } from '../geminiService';
import type { getClerkToken } from '../../lib/clerkToken';

beforeEach(() => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', undefined);
  vi.stubGlobal('Clerk', { session: { user: { id: 'user-1' }, getToken: vi.fn().mockResolvedValue('session-token') } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('sends selected backend document IDs with the authenticated chat request', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [], sources: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Explain plants', [{ id: 'server-id', name: 'notes.txt', type: 'TXT', content: '', size: 1 }], false);
  const [, request] = fetch.mock.calls[0];
  expect(request.headers.Authorization).toBe('Bearer session-token');
  expect(JSON.parse(request.body).document_ids).toEqual(['server-id']);
  expect(JSON.parse(request.body)).not.toHaveProperty('recent_questions');
});

it('passes the cancellation signal to chat fetch without adding it to the payload', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal('fetch', fetch);
  const { signal } = new AbortController();
  await getAiResponse('Explain plants', undefined, false, undefined, false, undefined, signal);
  expect(fetch.mock.calls[0][1].signal).toBe(signal);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty('signal');
});

it('skips fetch if stopped while waiting for the session', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal('fetch', fetch);
  const controller = new AbortController();
  const request = getAiResponse('Explain plants', undefined, false, undefined, false, undefined, controller.signal);
  controller.abort();
  await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps the grounded status, block citations and versioned evidence together', async () => {
  const answer = {
    status: 'partial',
    blocks: [{ type: 'text', value: 'Plants use light.', citation_ids: ['E2', 'E1'] }],
    sources: ['E1', 'E2'].map(evidence_id => ({
      document_id: 'doc', source_version: 'v2', title: 'notes.pdf', page_index: 1, evidence_id,
    })),
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => answer }));
  const file = { id: 'doc', name: 'notes.pdf', type: 'PDF' as const, content: '', size: 1 };
  expect(await getAiResponse('How?', [file], false)).toMatchObject(answer);
});

it.each([undefined, { userId: 'user-1', questions: [] }])('omits empty recent questions (%j)', async context => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Explain roots', undefined, false, 'openrouter/free', false, context);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty('recent_questions');
});

it('sends prior questions separately without changing model or selected document IDs', async () => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  const recentQuestions = ['Explain plants', 'Explain roots'];
  await getAiResponse('Give an example', [
    { id: 'server-id', name: 'notes.txt', type: 'TXT', content: 'Private source text', size: 1 },
  ], false, 'openrouter/free', true, { userId: 'user-1', questions: recentQuestions });
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer session-token');
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    text: 'Give an example', document_ids: ['server-id'], use_web_search: false,
    model: 'openrouter/free', level_up_mode: true, recent_questions: recentQuestions,
  });
});

it.each([undefined, 'false', 'TRUE', '1'])('preserves the exact default request body when planning is not enabled (%j)', async flag => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', flag);
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Current question', undefined, false, 'openrouter/free', false,
    { userId: 'user-1', questions: ['Prior question'] });
  expect(fetch.mock.calls[0][1].body).toBe('{"text":"Current question","use_web_search":false,"model":"openrouter/free","level_up_mode":false}');
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer session-token');
});

it.each(['other user', 'missing session', 'missing user', 'missing token'])('omits hints for %s', async scenario => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  const getToken = vi.fn().mockResolvedValue(scenario === 'missing token' ? null : 'token-B');
  const session = scenario === 'missing session' ? null : {
    user: scenario === 'missing user' ? undefined : { id: scenario === 'other user' ? 'user-2' : 'user-1' },
    getToken,
  };
  vi.stubGlobal('Clerk', { session });
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Current question', undefined, false, 'openrouter/free', false,
    { userId: 'user-1', questions: ['Prior question'] });
  const request = fetch.mock.calls[0][1];
  expect(JSON.parse(request.body)).not.toHaveProperty('recent_questions');
  expect(request.headers.Authorization).toBe(['missing session', 'missing token'].includes(scenario) ? undefined : 'Bearer token-B');
});

it.each([false, true])('binds both token attempts to the captured session and rechecks it (switch=%j)', async switchSession => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  let rejectTemplate!: (error: Error) => void;
  const templateToken = new Promise<string | null>((_, reject) => { rejectTemplate = reject; });
  const session = {
    user: { id: 'user-1' },
    getToken: vi.fn(function (this: { user: { id: string } }, options?: { template?: string; skipCache?: boolean }) {
      expect(this).toBe(session);
      return options?.template ? templateToken : Promise.resolve('token-A');
    }),
  };
  const otherSession = { user: { id: 'user-2' }, getToken: vi.fn().mockResolvedValue('token-B') };
  const clerk: { session: { user: { id: string }; getToken: NonNullable<Parameters<typeof getClerkToken>[0]> } } = { session };
  vi.stubGlobal('Clerk', clerk);
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  const request = getAiResponse('Current question', undefined, false, 'openrouter/free', false,
    { userId: 'user-1', questions: ['Prior question'] });
  expect(session.getToken).toHaveBeenCalledWith({ template: 'convex' });
  if (switchSession) clerk.session = otherSession;
  rejectTemplate(new Error('No Convex template'));
  await request;
  expect(session.getToken).toHaveBeenCalledTimes(2);
  expect(session.getToken).toHaveBeenLastCalledWith({ skipCache: true });
  expect(otherSession.getToken).not.toHaveBeenCalled();
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer token-A');
  const body = JSON.parse(fetch.mock.calls[0][1].body);
  if (switchSession) expect(body).not.toHaveProperty('recent_questions');
  else expect(body.recent_questions).toEqual(['Prior question']);
});

it('rechecks the captured session user after token acquisition', async () => {
  vi.stubEnv('VITE_RAG_V2_PLANNING_ENABLED', 'true');
  let resolveToken!: (token: string) => void;
  const token = new Promise<string>(resolve => { resolveToken = resolve; });
  const session = { user: { id: 'user-1' }, getToken: vi.fn(() => token) };
  vi.stubGlobal('Clerk', { session });
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  const request = getAiResponse('Current question', undefined, false, 'openrouter/free', false,
    { userId: 'user-1', questions: ['Prior question'] });
  session.user.id = 'user-2';
  resolveToken('token-A');
  await request;
  expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty('recent_questions');
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer token-A');
});

it('recaps completed turns locally without sending a transcript or querying the library', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const result = await getAiSummary('chat', [
    { id: 'q', text: 'Where?', sender: 'user', timestamp: 1 },
    { id: 'a', text: '', blocks: [{ type: 'text', value: 'Inside a cell.' }], sender: 'ai', timestamp: 2 },
    { id: 'q2', text: 'Incomplete', sender: 'user', timestamp: 3 },
    { id: 'a2', text: '', isTyping: true, sender: 'ai', timestamp: 4 },
  ]);
  expect(result.blocks[0].value).toContain('Where?');
  expect(result.blocks[0].value).toContain('Inside a cell.');
  expect(result.blocks[0].value).not.toContain('Incomplete');
  expect(fetch).not.toHaveBeenCalled();
});

it('summarizes indexed documents without posting their entire text to chat', async () => {
  const response = { status: 'degraded', blocks: [{ type: 'text', value: 'Excerpts' }], sources: ['notes.txt'] };
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
  vi.stubGlobal('fetch', fetch);
  const { signal } = new AbortController();
  const result = await getAiSummary('document', {
    id: 'server-id', name: 'notes.txt', type: 'TXT', content: 'Private source', size: 10000,
  }, 'openrouter/free', signal);
  const [url, request] = fetch.mock.calls[0];
  expect(url).toMatch(/\/api\/chat$/);
  expect(request.signal).toBe(signal);
  expect(JSON.parse(request.body)).toEqual({
    text: 'Summarize this document in detail.', document_ids: ['server-id'],
    use_web_search: false, model: 'openrouter/free', level_up_mode: false,
  });
  expect(result).toMatchObject(response);
});


it('sends non-default study style fields without changing selected document IDs', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Explain plants', [
    { id: 'server-id', name: 'notes.txt', type: 'TXT', content: 'Private source text', size: 1 },
  ], false, 'openrouter/free', false, undefined, undefined, {
    studyMode: 'socratic', answerLength: 'concise', customInstructions: '  Use a table.  ',
  });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    text: 'Explain plants', document_ids: ['server-id'], use_web_search: false,
    model: 'openrouter/free', level_up_mode: false,
    study_mode: 'socratic', answer_length: 'concise', custom_instructions: 'Use a table.',
  });
});

it('omits blank custom instructions and default style fields for compatibility', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ blocks: [] }) });
  vi.stubGlobal('fetch', fetch);
  await getAiResponse('Current question', undefined, false, 'openrouter/free', false, undefined, undefined, {
    studyMode: 'default', answerLength: 'standard', customInstructions: '   ',
  });
  expect(fetch.mock.calls[0][1].body).toBe(
    '{"text":"Current question","use_web_search":false,"model":"openrouter/free","level_up_mode":false}',
  );
});
