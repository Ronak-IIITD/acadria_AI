import { beforeEach, expect, it, vi } from 'vitest';
import { chatHistoryKey, clearChatHistory, conversationKey, clearSpaceChatHistory, clearDocumentChatHistory } from '../chatHistory';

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


const doc = { id: 'A', type: 'TXT' as const, name: 'Notes', content: '', size: 1 };
const second = { ...doc, id: 'B' };

it('scopes persisted history by owner, workspace and canonical document versions', () => {
  const key = conversationKey('one', 's', [doc, second]);
  expect(key).toEqual(conversationKey('one', 's', [second, doc, second]));
  expect(key).not.toEqual(conversationKey('one', 's', [doc]));
  expect(key).not.toEqual(conversationKey('one', 's', [{ ...doc, sourceVersion: 'v2' }, second]));
  expect(key).not.toEqual(conversationKey('two', 's', [doc, second]));
  expect(key).not.toEqual(conversationKey('one', 't', [doc, second]));
  expect(conversationKey(null, 's', [doc])).toBeNull();
  expect(conversationKey('one', 's', [])).toBeNull();
});

it('purges all and only the affected scoped conversations on document and space deletion', () => {
  const first = conversationKey('one', 's', [doc])!;
  const combined = conversationKey('one', 't', [doc, second])!;
  const remaining = conversationKey('one', 's', [second])!;
  const other = conversationKey('two', 's', [doc])!;
  const keys = new Set([first, combined, remaining, other]);
  vi.stubGlobal('localStorage', {
    get length() { return keys.size; }, key: (i: number) => [...keys][i], removeItem: (key: string) => keys.delete(key),
  });
  try {
    clearDocumentChatHistory('one', 'A');
    expect([...keys]).toEqual([remaining, other]);
    clearSpaceChatHistory('one', 's');
    expect([...keys]).toEqual([other]);
    clearChatHistory('two');
    expect(keys.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
