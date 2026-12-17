import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFlashcards } from '../../hooks/useFlashcards';
import { clearOnSignOut, flashcardKey, sharedDeviceKey, spacesKey } from '../../lib/studyStorage';
import { removeSpaceSource } from '../StudySpaces';
import SettingsPanel from '../SettingsPanel';
import type { Flashcard } from '../../domain/studyTypes';

const profile = vi.hoisted(() => vi.fn());
vi.mock('@clerk/react', () => ({
  useUser: () => ({ user: { id: 'a', fullName: 'Test Learner', primaryEmailAddress: { emailAddress: 'test@example.test' } } }),
  useClerk: () => ({ openUserProfile: profile }),
}));

const values = new Map<string, string>();
const card: Flashcard = {
  id: 'one', documentId: 'doc', front: 'Question', back: 'Answer', interval: 1, repetitions: 0,
  easeFactor: 2.5, difficulty: 0, nextReviewDate: new Date(), created: new Date(),
};
beforeEach(() => {
  values.clear();
  vi.mocked(localStorage.getItem).mockReset().mockImplementation(key => values.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockReset().mockImplementation((key, value) => { values.set(key, value); });
  vi.mocked(localStorage.removeItem).mockReset().mockImplementation(key => { values.delete(key); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('loads a deck only for its signed-in owner, preserving review dates and ignoring legacy data', () => {
  values.set('studysync_flashcards', JSON.stringify({ doc: [card] }));
  const { result, rerender } = renderHook(owner => useFlashcards(owner), { initialProps: 'a' });
  expect(result.current[0]).toEqual({});
  const updateA = result.current[1];
  act(() => updateA({ doc: [card] }));
  expect(values.has(flashcardKey('a'))).toBe(true);
  rerender('b');
  act(() => updateA({ doc: [card] }));
  expect(result.current[0]).toEqual({});
  expect(values.has(flashcardKey('b'))).toBe(false);
  rerender('a');
  expect(result.current[0].doc[0]).toEqual(card);
});

it('preserves an unreadable cache and exposes browser write failures', () => {
  values.set(flashcardKey('a'), 'malformed');
  const { result, rerender } = renderHook(owner => useFlashcards(owner), { initialProps: 'a' });
  act(() => result.current[1]({ doc: [card] }));
  expect(result.current[2]).toMatch(/could not be saved/);
  expect(values.get(flashcardKey('a'))).toBe('malformed');
  rerender('b');
  vi.mocked(localStorage.setItem).mockImplementationOnce(() => { throw new Error('quota'); });
  act(() => result.current[1]({ doc: [card] }));
  expect(result.current[2]).toMatch(/could not be saved/);
  expect(result.current[0].doc).toEqual([card]);
});

it('displays the current Clerk profile and opens its real management dialog', () => {
  const onClose = vi.fn();
  render(<SettingsPanel isOpen activeSection="account" onClose={onClose} onNavigate={vi.fn()} />);
  expect(screen.getByText('Test Learner')).toBeVisible();
  expect(screen.getByText('test@example.test')).toBeVisible();
  expect(screen.queryByText(/billing|pricing|referral/i)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Manage profile' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(profile).toHaveBeenCalledOnce();
});

it('clears only the selected owner’s records after opting into shared device cleanup', () => {
  values.set(spacesKey('a'), '[]');
  values.set(flashcardKey('a'), '{}');
  values.set(flashcardKey('b'), '{}');
  clearOnSignOut('a');
  expect(values.has(flashcardKey('a'))).toBe(true);
  render(<SettingsPanel isOpen activeSection="data" onClose={vi.fn()} onNavigate={vi.fn()} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(values.get(sharedDeviceKey('a'))).toBe('true');
  clearOnSignOut('a');
  expect(values.has(flashcardKey('a'))).toBe(false);
  expect(values.has(spacesKey('a'))).toBe(false);
  expect(values.has(flashcardKey('b'))).toBe(true);
});

it('requires confirmation for a local reset and never claims to erase hosted data', () => {
  values.set(spacesKey('a'), '[]');
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal('confirm', confirm);
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  render(<SettingsPanel isOpen activeSection="data" onClose={vi.fn()} onNavigate={vi.fn()} />);
  const clear = screen.getByRole('button', { name: 'Clear my local study data' });
  fireEvent.click(clear);
  expect(values.has(spacesKey('a'))).toBe(true);
  fireEvent.click(clear);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(values.has(spacesKey('a'))).toBe(false);
  expect(reload).toHaveBeenCalledOnce();
});

it('removes deleted sources from saved spaces without dropping other records', () => {
  values.set(spacesKey('a'), JSON.stringify([{ id: '1', name: 'Example', ids: ['doc', 'other'] }]));
  expect(removeSpaceSource('a', 'doc')).toBe(true);
  expect(JSON.parse(values.get(spacesKey('a'))!)[0].ids).toEqual(['other']);
});
