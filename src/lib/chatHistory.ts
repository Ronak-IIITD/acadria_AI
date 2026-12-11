const LEGACY_KEY = 'chatHistory';

/** Chat history is scoped to the signed-in owner; anonymous fallback keeps the legacy key. */
export const chatHistoryKey = (userId?: string | null) => {
  const id = userId?.trim();
  return id ? `${LEGACY_KEY}:${id}` : LEGACY_KEY;
};

/** Sign-out clears the owner's history plus any ownerless legacy history. */
export const clearChatHistory = (userId?: string | null) => {
  const id = userId?.trim();
  localStorage.removeItem(chatHistoryKey(id));
  if (id) localStorage.removeItem(LEGACY_KEY);
};
