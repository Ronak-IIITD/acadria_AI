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
