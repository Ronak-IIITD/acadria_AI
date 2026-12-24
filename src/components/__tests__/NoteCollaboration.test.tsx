import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import StudyStudio from '../StudyStudio';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'test-session' }));
const props = { files: [], selected: [], onClose: vi.fn(), onSource: vi.fn() };
const token = 'x'.repeat(43);
const note = { title: 'Energy', body: 'Original', revision: 1 };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
afterEach(() => { vi.unstubAllGlobals(); });

it('explains revoked access while keeping unsaved text available to copy', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(json(note)).mockResolvedValueOnce(json({ detail: 'Shared item not found' }, 404));
  vi.stubGlobal('fetch', fetch);
  render(<StudyStudio {...props} initial="Open shared" />);
  fireEvent.change(screen.getByLabelText('Access code'), { target: { value: token } });
  await click('Open for editing');
  fireEvent.change(await screen.findByLabelText('Text'), { target: { value: 'Draft' } });
  await click('Save changes');
  expect(await screen.findByRole('alert')).toHaveTextContent(/revoked/i);
  expect(screen.getByLabelText('Text')).toHaveValue('Draft');
});

it('keeps the edit code separate from read access and revokes it independently', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(json({ token })).mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  render(<StudyStudio {...props} initial={{ ...note, kind: 'note', sources: [], id: 'a', shared: true,
    created_at: '', updated_at: '' }} />);
  fireEvent.click(screen.getByText('Collaborate'));
  await click('Create edit code');
  expect(await screen.findByLabelText('Edit code')).toHaveValue(token);
  expect(screen.queryByLabelText('Access code')).toBeNull();
  await click('Revoke edit access');
  await screen.findByRole('button', { name: 'Create edit code' });
  expect(screen.queryByDisplayValue(token)).toBeNull();
  expect(screen.getByText('Share text · Active')).toBeVisible();
  expect(fetch.mock.calls[1][1].method).toBe('DELETE');
});

it('preserves a conflicting draft and reloads only on confirmation', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(json(note)).mockResolvedValueOnce(json({ detail: 'Conflict' }, 409))
    .mockResolvedValueOnce(json({ ...note, body: 'Latest', revision: 2 }))
    .mockResolvedValueOnce(json({ ...note, body: 'Merged', revision: 3 }));
  vi.stubGlobal('fetch', fetch);
  render(<StudyStudio {...props} initial="Open shared" />);
  fireEvent.change(screen.getByLabelText('Access code'), { target: { value: token } });
  await click('Open for editing');
  fireEvent.change(await screen.findByLabelText('Text'), { target: { value: 'Draft' } });
  await click('Save changes');
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Text')).toHaveValue('Draft');
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
  await click('Reload latest');
  expect(fetch).toHaveBeenCalledTimes(2);
  await click('Reload latest');
  fireEvent.change(await screen.findByDisplayValue('Latest'), { target: { value: 'Merged' } });
  await click('Save changes');
  expect(await screen.findByText(/Revision 3/)).toBeVisible();
  expect(fetch.mock.calls[3][0]).toMatch(/\/library\/collaboration$/);
  expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({ token, ...note, revision: 2, body: 'Merged' });
});
