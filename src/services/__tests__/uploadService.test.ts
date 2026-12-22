import { afterEach, expect, it, vi } from 'vitest';
import { getDocumentContent, getDocumentPreview, importWebPage, listDocumentsFromBackend, uploadDocumentsToBackend } from '../uploadService';
import { getClerkToken } from '../../lib/clerkToken';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: vi.fn(async () => 'session-token') }));
afterEach(() => vi.unstubAllGlobals());

it('posts the page URL only to the authenticated import endpoint', async () => {
  const url = 'https://example.org/read';
  const result = { filename: 'Web - example.org - abc.txt', document_id: 'abc', status: 'success', size: 215 };
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => result });
  vi.stubGlobal('fetch', request);
  vi.mocked(getClerkToken).mockResolvedValueOnce(null);
  await expect(importWebPage(url)).rejects.toThrow(/sign in/i);
  expect(request).not.toHaveBeenCalled();
  await expect(importWebPage(url)).resolves.toEqual(result);
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/api\/upload\/web$/), expect.objectContaining({
    method: 'POST', headers: { Authorization: 'Bearer session-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  }));
});

it('reports rejected or unconfirmed imports without retrying', async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Redirect blocked' }), { status: 400 }))
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(null, { status: 502 }))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'success', document_id: 'abc' }) });
  vi.stubGlobal('fetch', request);
  for (const message of [/Redirect blocked/, /check your materials/i, /check your materials/i, /check your materials/i]) {
    await expect(importWebPage('https://example.org')).rejects.toThrow(message);
  }
  expect(request).toHaveBeenCalledTimes(4);
});

it('loads an authenticated preview for the requested version and rejects stale or empty text', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  vi.mocked(getClerkToken).mockResolvedValueOnce(null);
  await expect(getDocumentPreview('doc')).rejects.toThrow(/sign in/i);
  expect(request).not.toHaveBeenCalled();
  const { signal } = new AbortController();
  const preview = { text: 'λ = 500 nm', source_version: 'v1+2' };
  request.mockResolvedValue({ ok: true, json: async () => preview });
  await expect(getDocumentPreview('doc #1', 'v1+2', signal)).resolves.toBe(preview.text);
  expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/api\/documents\/doc%20%231\/preview\?source_version=v1%2B2$/),
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer session-token' }), signal }));
  await expect(getDocumentPreview('doc', 'v2')).rejects.toThrow(/preview/i);
  request.mockResolvedValue({ ok: true, json: async () => ({ ...preview, text: '  ' }) });
  await expect(getDocumentPreview('doc')).rejects.toThrow(/preview/i);
});

it('binds an original download to the version visible when selected', async () => {
  const request = vi.fn().mockResolvedValue(new Response(null, { status: 409 }));
  vi.stubGlobal('fetch', request);
  await expect(getDocumentContent('doc', 'v2')).rejects.toThrow(/version/i);
  expect(request.mock.calls[0][0]).toMatch(/\/doc\/content\?source_version=v2$/);
});

it('never sends source bytes without a session', async () => {
  vi.mocked(getClerkToken).mockResolvedValueOnce(null);
  vi.stubGlobal('fetch', vi.fn());
  await expect(uploadDocumentsToBackend([new File(['private'], 'a.txt')])).rejects.toThrow(/sign in/i);
  expect(fetch).not.toHaveBeenCalled();
});

it('sends authenticated multipart and distinguishes partial, pending and failed indexing', async () => {
  const files = ['a', 'b', 'c'].map(name => new File(['test'], `${name}.txt`));
  const documents = [
    { filename: 'a.txt', document_id: '1', status: 'success', document_status: 'partial' },
    { filename: 'b.txt', document_id: '2', status: 'success', document_status: 'processing' },
    { filename: 'c.txt', status: 'error', error: 'Empty file' },
  ];
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ documents }) });
  vi.stubGlobal('fetch', request);
  const progress = vi.fn();
  await uploadDocumentsToBackend(files, progress);
  const options = request.mock.calls[0][1];
  expect(options.headers).toEqual({ Authorization: 'Bearer session-token' });
  expect(options.body.getAll('files')).toHaveLength(3);
  expect(progress.mock.calls.map(([item]) => item.status)).toEqual(['completed', 'processing', 'error']);
});

it('rejects incomplete upload results instead of pairing the wrong document with a local file', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    documents: [{ filename: 'b.txt', document_id: 'b', status: 'success' }],
  }) }));
  await expect(uploadDocumentsToBackend([new File(['a'], 'a.txt'), new File(['b'], 'b.txt')]))
    .rejects.toThrow(/check your materials/i);
});

it('rejects invalid IDs on retained files even when indexing failed', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    documents: [{ filename: 'a.txt', document_id: 42, status: 'error', document_status: 'failed' }],
  }) }));
  await expect(uploadDocumentsToBackend([new File(['a'], 'a.txt')])).rejects.toThrow(/check your materials/i);
});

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

it('maps a single blank from the quiz API and rejects ambiguous prompts', async () => {
  const { generateQuiz } = await import('../studyToolsService');
  const q = { type: 'fill-in-the-blank', question: 'Mass: ___ g', options: null,
    correct_answer: '3.20', explanation: 'See the correction.', difficulty: 'easy' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [q] }));
  expect((await generateQuiz('doc', 1)).questions[0]).toMatchObject({ type: q.type, correctAnswer: '3.20' });
  q.question = '___ and ___';
  await expect(generateQuiz('doc', 1)).rejects.toThrow(/invalid questions/);
});

it('maps multi-select keys without splitting labels and rejects malformed keys', async () => {
  const { generateQuiz } = await import('../studyToolsService');
  const q = { type: 'multi-select', question: 'Which?', options: ['A, B', 'C', 'D'],
    correct_answer: ['C', 'A, B'], explanation: 'Both.', difficulty: 'easy' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [q] }));
  expect((await generateQuiz('doc', 1)).questions[0].correctAnswer).toEqual(q.correct_answer);
  q.correct_answer = ['C', 'C'];
  await expect(generateQuiz('doc', 1)).rejects.toThrow(/invalid questions/);
});

it('maps an optional quiz hint from the study API', async () => {
  const { generateQuiz } = await import('../studyToolsService');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    type: 'multiple-choice', question: 'Which?', hint: 'Think of the first source.', options: ['A', 'B'],
    correct_answer: 'A', explanation: 'Because.', difficulty: 'easy',
  }] }));
  const quiz = await generateQuiz('doc', 1, 'easy');
  expect(quiz.questions[0]).toMatchObject({ hint: 'Think of the first source.', correctAnswer: 'A' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{
    type: 'short-answer', question: 'Which?', options: null,
    correct_answer: 'A', explanation: 'Because.', difficulty: 'easy',
  }] }));
  const legacy = await generateQuiz('doc', 1, 'easy');
  expect(legacy.questions[0].hint).toBeUndefined();
});

it('preserves structured provider messages for all four study tools', async () => {
  const { generateQuiz, generateFlashcards, generateKeyTakeaways, generateSummary } = await import('../studyToolsService');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false, status: 429, json: async () => ({ detail: { message: 'Quota reached.', suggestion: 'Wait 30 seconds.' } }),
  }));
  for (const generate of [generateQuiz, generateFlashcards, generateKeyTakeaways, generateSummary]) {
    await expect(generate('id')).rejects.toThrow('Quota reached. Wait 30 seconds.');
  }
});
