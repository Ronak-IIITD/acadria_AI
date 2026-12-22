import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StudyStudio from '../StudyStudio';
import type { Item } from '../../services/library';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'test-session' }));
afterEach(() => vi.unstubAllGlobals());

const coding = { language: 'JavaScript', question: 'Return the largest mass.', sourceIndexes: [0],
  rubric: ['Return the maximum.', 'Handle an empty list.', 'Use the stated units.'],
  exampleInput: '[3.2, 2.1]', expectedOutput: '3.2', sample: 'function largest(xs) {\n  return xs.length ? Math.max(...xs) : null;\n}' };
const prompt: Item = { kind: 'quiz', id: 'q', revision: 1, title: 'Coding: Mass', body: coding.question,
  sources: [{ document_id: 'one', source_version: 'v1', title: 'Report', quote: 'Mass in grams.' }],
  data: { coding }, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), shared: false };
const file = { name: 'Report', id: 'one', type: 'TXT' as const, size: 10, content: '', sourceVersion: 'v1' };
const props = { files: [file], selected: [file], onClose: vi.fn(), onSource: vi.fn() };
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

it('requests a single coding task for the chosen version and programming language', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ ...prompt, job: { status: 'completed', attempt: 1 } }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial="Create" />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'coding' } });
  fireEvent.change(screen.getByLabelText('Programming language'), { target: { value: 'JavaScript' } });
  await click('Generate');
  expect(await screen.findByText(coding.question)).toBeVisible();
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ kind: 'quiz', count: 1,
    code_language: 'JavaScript', document_ids: ['one'], source_versions: { one: 'v1' } });
  expect(screen.queryByText('Start coding')).toBeNull();
  expect(screen.queryByText(/Math.max/)).toBeNull();
});

it.each([false, true])('preserves inert code through resume, submission and scoring (timed: %s)', async timed => {
  let item = prompt;
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init.method === 'GET') return Response.json({ items: [item] });
    const body = JSON.parse(init.body);
    item = { ...prompt, ...body, id: 'a', revision: (body.revision ?? 0) + 1 };
    return Response.json(item);
  }));
  const view = render(<StudyStudio {...props} initial={prompt} />);
  await click(timed ? 'Start timed coding test' : 'Start coding');
  const input = await screen.findByRole('textbox', { name: 'Your JavaScript code' });
  expect(input).toHaveAttribute('spellcheck', 'false');
  expect(input).toHaveAccessibleDescription(/not executed/i);
  expect(!!screen.queryByRole('timer')).toBe(timed);
  expect(screen.getByText(coding.exampleInput)).toBeVisible();
  expect(screen.getByText(coding.expectedOutput)).toBeVisible();
  expect(screen.getByText('Mass in grams.')).toBeVisible();
  expect(screen.queryByText(/Math.max/)).toBeNull();
  expect(screen.getByText('Submit code')).toBeDisabled();
  const deadline = item.data?.deadline;
  const answer = '  // <img src=x onerror=alert(1)>\nfunction largest(xs) {\n\treturn xs[0];\n}\n';
  fireEvent.change(input, { target: { value: answer } });
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  await click('Save and close');
  await waitFor(() => expect(input).not.toBeInTheDocument());
  await screen.findByText('Resume coding');
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
  view.unmount();
  render(<StudyStudio {...props} />);
  await click(item.title);
  await click('Resume coding');
  expect(screen.getByLabelText('Your JavaScript code')).toHaveValue(answer);
  expect(item.data?.deadline).toBe(deadline);
  await click('Submit code');
  expect((await screen.findByText(/Math.max/)).textContent).toBe(coding.sample);
  expect(screen.getByText(/onerror/).textContent).toBe(answer);
  expect(document.querySelector('img')).toBeNull();
  expect(item.body).toContain(answer);
  expect(item.kind).toBe('attempt');
  fireEvent.click(screen.getByLabelText(coding.rubric[2]));
  await click('Save self-assessment');
  await screen.findByText('Self-assessed: 1/3');
  await click('Progress');
  await screen.findByText('Self-assessed: 1/3');
  expect(screen.queryByText(/1\/3 correct/)).toBeNull();
  await click(item.title);
  expect(screen.getByLabelText(coding.rubric[2])).toBeChecked();
  expect(item.data?.response).toBe(answer);
});

it('locks expired code and recovers a conflicting submission as a separate private attempt', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ detail: 'Item changed' }, { status: 409 }))
    .mockImplementationOnce(async (_url, init) => Response.json({ ...prompt, ...JSON.parse(init.body), id: 'recovered' }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial={{ ...prompt, kind: 'exam',
    data: { coding, started: 1, deadline: 2, response: 'return 0;' } }} />);
  await click('Resume coding');
  expect(screen.getByLabelText('Your JavaScript code')).toBeDisabled();
  await click('Submit code');
  expect(await screen.findByRole('alert')).toHaveTextContent('Item changed');
  expect(screen.getByLabelText('Your JavaScript code')).toHaveValue('return 0;');
  expect(screen.getByLabelText('Your JavaScript code')).toHaveAttribute('readonly');
  expect(screen.getByLabelText('Your JavaScript code')).toBeEnabled();
  expect(screen.queryByText(/Math.max/)).toBeNull();
  await click('Submit as separate attempt');
  expect(await screen.findByText('Sample solution')).toBeVisible();
  const [url, init] = request.mock.calls[1];
  expect(url).toMatch(/\/library$/);
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toMatchObject({ kind: 'attempt', data: { coding, response: 'return 0;', deadline: 2 } });
});

it.each([{ sourceIndexes: [1] }, { language: '' }, { expectedOutput: ' ' }, { rubric: ['A', 'B'] }])(
  'withholds invalid coding prompts', change => {
    render(<StudyStudio {...props} initial={{ ...prompt, data: { coding: { ...coding, ...change } } }} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/incomplete/);
    expect(screen.queryByText('Start coding')).toBeNull();
  });
