import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHAT_STYLE, MAX_CUSTOM_INSTRUCTIONS, chatStyleKey, customInstructionsLength,
  hasCustomChatStyle, loadChatStyle, saveChatStyle,
} from '../chatStyle';
import { clearStudyData } from '../studyStorage';

const values = new Map<string, string>();
beforeEach(() => {
  values.clear();
  vi.mocked(localStorage.getItem).mockReset().mockImplementation(key => values.get(key) ?? null);
  vi.mocked(localStorage.setItem).mockReset().mockImplementation((key, value) => { values.set(key, value); });
  vi.mocked(localStorage.removeItem).mockReset().mockImplementation(key => { values.delete(key); });
});
afterEach(() => {
  vi.mocked(localStorage.getItem).mockReset();
  vi.mocked(localStorage.setItem).mockReset();
  vi.mocked(localStorage.removeItem).mockReset();
});

it('loads defaults for missing, malformed and invalid stored style', () => {
  expect(loadChatStyle('learner')).toEqual(DEFAULT_CHAT_STYLE);
  values.set(chatStyleKey('learner'), 'not json');
  expect(loadChatStyle('learner')).toEqual(DEFAULT_CHAT_STYLE);
  for (const bad of [
    { studyMode: 'exam', answerLength: 'standard', customInstructions: '' },
    { studyMode: 'default', answerLength: 'huge', customInstructions: '' },
    { studyMode: 'default', answerLength: 'standard', customInstructions: 7 },
    { studyMode: 'default', answerLength: 'standard', customInstructions: 'invalid\u007f' },
    { studyMode: 'default', answerLength: 'standard', customInstructions: 'x'.repeat(MAX_CUSTOM_INSTRUCTIONS + 1) },
  ]) {
    values.set(chatStyleKey('learner'), JSON.stringify(bad));
    expect(loadChatStyle('learner')).toEqual(DEFAULT_CHAT_STYLE);
  }
});

it('saves trimmed style per owner and preserves invalid existing values on write failure', () => {
  const style = { studyMode: 'socratic' as const, answerLength: 'concise' as const, customInstructions: '  Use short bullets.  ' };
  expect(saveChatStyle('learner-a', style)).toBe(true);
  expect(loadChatStyle('learner-a')).toEqual({ ...style, customInstructions: 'Use short bullets.' });
  expect(loadChatStyle('learner-b')).toEqual(DEFAULT_CHAT_STYLE);
  expect(hasCustomChatStyle(loadChatStyle('learner-a'))).toBe(true);
  expect(hasCustomChatStyle({ ...DEFAULT_CHAT_STYLE, customInstructions: '   ' })).toBe(false);

  values.set(chatStyleKey('learner-a'), 'malformed');
  vi.mocked(localStorage.setItem).mockImplementationOnce(() => { throw new Error('Blocked'); });
  expect(saveChatStyle('learner-a', style)).toBe(false);
  expect(values.get(chatStyleKey('learner-a'))).toBe('malformed');
  expect(saveChatStyle('', style)).toBe(false);
});

it('counts custom instructions in Unicode code points and clears with local study data', () => {
  expect(customInstructionsLength('a😀e\u0301')).toBe(4);
  expect(customInstructionsLength('x'.repeat(MAX_CUSTOM_INSTRUCTIONS))).toBe(MAX_CUSTOM_INSTRUCTIONS);
  saveChatStyle('learner-a', { studyMode: 'learning_guide', answerLength: 'detailed', customInstructions: '' });
  saveChatStyle('learner-b', { studyMode: 'socratic', answerLength: 'concise', customInstructions: 'Keep it brief' });
  clearStudyData('learner-a');
  expect(values.has(chatStyleKey('learner-a'))).toBe(false);
  expect(loadChatStyle('learner-b').studyMode).toBe('socratic');
});
