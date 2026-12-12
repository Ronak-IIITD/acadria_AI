const LEGACY_KEY = 'chatHistory';

/** Chat history is scoped to the signed-in owner; anonymous fallback keeps the legacy key. */
export const chatHistoryKey = (userId?: string | null, spaceId?: string) => {
  const id = userId?.trim();
  if (id && spaceId) return `spaceChat:${encodeURIComponent(id)}:${spaceId}`;
  return id ? `${LEGACY_KEY}:${id}` : LEGACY_KEY;
};

/** Sign-out clears the owner's history plus any ownerless legacy history. */
export const clearChatHistory = (userId?: string | null) => {
  const id = userId?.trim();
  localStorage.removeItem(chatHistoryKey(id));
  if (!id) return;
  localStorage.removeItem(LEGACY_KEY);
  const prefix = `spaceChat:${encodeURIComponent(id)}:`;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) localStorage.removeItem(key);
  }
};
