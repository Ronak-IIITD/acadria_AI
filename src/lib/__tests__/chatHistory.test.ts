import { beforeEach, expect, it, vi } from 'vitest';
import { chatHistoryKey, clearChatHistory } from '../chatHistory';

beforeEach(() => {
  vi.clearAllMocks();
});

it('scopes chat history to the signed-in owner and keeps the legacy fallback', () => {
  expect(chatHistoryKey('user_123')).toBe('chatHistory:user_123');
  expect(chatHistoryKey('  ')).toBe('chatHistory');
  expect(chatHistoryKey()).toBe('chatHistory');
});

it('clears scoped and ownerless history on sign-out', () => {
  clearChatHistory('user_123');
  expect(localStorage.removeItem).toHaveBeenCalledWith('chatHistory:user_123');
  expect(localStorage.removeItem).toHaveBeenCalledWith('chatHistory');
});

it('clears only the signing-out owner’s space histories', () => {
  const key = chatHistoryKey('one', 'space-a');
  expect(key).not.toBe(chatHistoryKey('one'));
  expect(key).not.toBe(chatHistoryKey('one', 'space-b'));
  const other = chatHistoryKey('two', 'space-a');
  const removeItem = vi.fn();
  vi.stubGlobal('localStorage', { length: 2, key: (index: number) => [key, other][index], removeItem });
  try {
    clearChatHistory('one');
    expect(removeItem).toHaveBeenCalledWith(key);
    expect(removeItem).not.toHaveBeenCalledWith(other);
  } finally {
    vi.unstubAllGlobals();
  }
});
