import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StudyStudio from '../StudyStudio';
import type { Item } from '../../services/library';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'test-session' }));
afterEach(() => vi.unstubAllGlobals());

const essay = { question: 'Explain the correction.', rubric: ['Identify the affected sample.', 'Compare both masses.'],
  sample: 'The sample was reweighed.', sourceIndexes: [0] };
const prompt: Item = { kind: 'quiz', id: 'p', revision: 1, title: 'Essay: Willow', body: essay.question,
  sources: [{ document_id: 'one', title: 'Report', quote: 'Willow mass was corrected to 3.20 g.' }],
  data: { essay }, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), shared: false };
const props = { files: [], selected: [], onClose: vi.fn(), onSource: vi.fn() };
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

it('requests exactly one essay from the selected version and previews it before saving', async () => {
  const file = { name: 'Report', id: 'one', type: 'TXT' as const, size: 10, content: '', sourceVersion: 'v2' };
  const request = vi.fn().mockResolvedValueOnce(Response.json({ ...prompt, job: { status: 'completed', attempt: 1 } }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial="Create" files={[file, { ...file, id: 'other' }]} selected={[file]} />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'essay' } });
  await click('Generate');
  await screen.findByText(essay.question);
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
    kind: 'quiz', essay: true, count: 1, document_ids: ['one'], source_versions: { one: 'v2' },
  });
  expect(screen.getByText('Save to library')).toBeVisible();
  expect(screen.queryByText('Start essay')).toBeNull();
});

it('does not award points for an empty expired submission', async () => {
  const empty = { ...prompt, kind: 'exam' as const, data: { essay, started: 1, deadline: 2, response: '' } };
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => Response.json({ ...empty, ...JSON.parse(init.body), revision: 2 })));
  render(<StudyStudio {...props} initial={empty} />);
  await click('Resume essay');
  await click('Submit essay');
  expect(await screen.findByText('No response: 0/2')).toBeVisible();
  expect(screen.getByLabelText(essay.rubric[0])).toBeDisabled();
});

it.each([false, true])('persists an essay, locks before self-review and keeps scores separate (timed: %s)', async timed => {
  let item = prompt;
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init.method === 'GET') return Response.json({ items: [item] });
    const body = JSON.parse(init.body);
    if (init.method === 'PUT') expect(body.revision).toBe(item.revision);
    item = { ...prompt, ...body, id: 'a', revision: (body.revision ?? 0) + 1 };
    return Response.json(item);
  }));
  const view = render(<StudyStudio {...props} initial={prompt} />);
  await click(timed ? 'Start timed essay' : 'Start essay');
  const input = await screen.findByRole('textbox', { name: 'Your essay' });
  expect(!!screen.queryByRole('timer')).toBe(timed);
  expect(screen.getAllByText(essay.rubric[0]).length).toBeGreaterThan(0);
  expect(screen.getAllByText(prompt.sources[0].quote!).length).toBeGreaterThan(0);
  expect(screen.queryByText(essay.sample)).toBeNull();
  const deadline = item.data?.deadline;
  fireEvent.change(input, { target: { value: 'I compared the samples.\nHere is my reasoning.' } });
  await click('Save and close');
  await screen.findByText('Resume essay');
  view.unmount();
  render(<StudyStudio {...props} />);
  await click(item.title);
  await click('Resume essay');
  expect(screen.getByLabelText('Your essay')).toHaveValue('I compared the samples.\nHere is my reasoning.');
  expect(item.data?.deadline).toBe(deadline);
  await click('Submit essay');
  expect(await screen.findByText(essay.sample)).toBeVisible();
  expect(screen.queryByLabelText('Your essay')).toBeNull();
  expect(item.kind).toBe('attempt');
  fireEvent.click(screen.getByLabelText(essay.rubric[0]));
  await click('Save self-assessment');
  await screen.findByText('Self-assessed: 1/2');
  await click('Progress');
  await screen.findByText('Self-assessed: 1/2');
  expect(screen.queryByText(/1\/2 correct/)).toBeNull();
  expect(item.data?.response).toContain('Here is my reasoning.');
  await click(item.title);
  expect(screen.getByLabelText(essay.rubric[0])).toBeChecked();
  expect(screen.getByLabelText(essay.rubric[1])).not.toBeChecked();
});

it('locks an expired essay and keeps the saved answer intact on a revision conflict', async () => {
  const exam: Item = { ...prompt, kind: 'exam', data: { essay, started: 1, deadline: 2, response: 'My draft' } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Item changed' }, { status: 409 })));
  render(<StudyStudio {...props} initial={exam} />);
  await click('Resume essay');
  expect(screen.getByLabelText('Your essay')).toBeDisabled();
  await click('Submit essay');
  expect(await screen.findByRole('alert')).toHaveTextContent('Item changed');
  expect(screen.getByLabelText('Your essay')).toHaveValue('My draft');
  expect(screen.queryByText(essay.sample)).toBeNull();
});

it('refuses to start an essay with missing references', () => {
  render(<StudyStudio {...props} initial={{ ...prompt, sources: [] }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/incomplete/);
  expect(screen.queryByText('Start essay')).toBeNull();
});
