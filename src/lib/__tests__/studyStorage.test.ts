import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearOnSignOut, clearStudyData, clearPractice, loadPractice, savePractice, sharedDeviceKey } from '../studyStorage';

const values = new Map<string, string>();
const scope = { owner: 'one', documentId: 'a', version: 'v1' };
const draft = {
  questions: [{ id: 'manual-0', type: 'short-answer' as const, difficulty: 'mixed' as const,
    question: 'Which tree?', correctAnswer: 'Alder', explanation: '' }],
  index: 0, answers: [null], draft: 'Al', selected: [], seconds: 8,
};

beforeEach(() => {
  values.clear();
  vi.stubGlobal('localStorage', {
    get length() { return values.size; },
    key: (i: number) => [...values.keys()][i],
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('isolates drafts by owner, source and revision and clears only the requested scope', () => {
  const other = { ...scope, owner: 'one:two' };
  const sibling = { ...scope, documentId: 'a:b' };
  const revision = { ...scope, version: 'v2' };
  savePractice(scope, draft);
  expect(loadPractice(scope)?.draft).toBe('Al');
  for (const key of [other, sibling, revision]) {
    expect(loadPractice(key)).toBeUndefined();
    savePractice(key, draft);
  }
  clearPractice(scope.owner, scope.documentId);
  expect(loadPractice(scope)).toBeUndefined();
  expect(loadPractice(revision)).toBeUndefined();
  expect(loadPractice(sibling)).toBeDefined();
  clearStudyData(scope.owner);
  expect(loadPractice(sibling)).toBeUndefined();
  expect(loadPractice(other)).toBeDefined();
});

it('skips unversioned and shared-device writes and clears previous drafts on sign-out', () => {
  savePractice({ ...scope, version: '' }, draft);
  expect(values.size).toBe(0);
  savePractice(scope, draft);
  values.set(sharedDeviceKey(scope.owner), 'true');
  expect(loadPractice(scope)).toBeUndefined();
  savePractice({ ...scope, documentId: 'b' }, draft);
  expect(values.size).toBe(2);
  clearOnSignOut(scope.owner);
  expect(values.size).toBe(1);
});

it('rejects corrupt drafts and survives blocked storage', () => {
  savePractice(scope, draft);
  const key = [...values.keys()][0];
  for (const bad of ['{', JSON.stringify({ ...draft, index: 99 }), JSON.stringify({ ...draft, questions: [{}] })]) {
    values.set(key, bad);
    expect(loadPractice(scope)).toBeUndefined();
  }
  vi.stubGlobal('localStorage', { getItem() { throw new Error('Blocked'); } });
  expect(loadPractice(scope)).toBeUndefined();
  expect(savePractice(scope, draft)).toBe(false);
});
