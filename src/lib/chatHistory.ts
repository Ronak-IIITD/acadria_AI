import type { StudyFile } from '../types';

const LEGACY_KEY = 'chatHistory';

/** Legacy keys are retained solely for cleanup. Never restore unscoped messages. */
export const chatHistoryKey = (userId?: string | null, spaceId?: string) => {
  const id = userId?.trim();
  if (id && spaceId) return 'spaceChat:' + encodeURIComponent(id) + ':' + spaceId;
  return id ? LEGACY_KEY + ':' + id : LEGACY_KEY;
};

const ownerPrefix = (owner: string) => 'chat:v2:' + encodeURIComponent(owner) + ':';
const spacePrefix = (owner: string, spaceId?: string) => ownerPrefix(owner) + encodeURIComponent(spaceId ?? '') + ':';

/** Reordering a selection preserves its conversation. A replacement source starts a new one. */
export function conversationKey(userId: string | null | undefined, spaceId: string | undefined, files: StudyFile[]) {
  if (!userId?.trim() || !files.length || files.some(file => !file.id.trim())) return null;
  const versions = new Map(files.map(file => [file.id, file.sourceVersion ?? null]));
  const selection = [...versions.keys()].sort().map(id => [id, versions.get(id)]);
  return spacePrefix(userId.trim(), spaceId) + JSON.stringify(selection);
}

function removeMatching(matches: (key: string) => boolean) {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && matches(key)) localStorage.removeItem(key);
  }
}

export function clearSpaceChatHistory(userId?: string | null, spaceId?: string) {
  const id = userId?.trim();
  if (!id) return;
  try {
    localStorage.removeItem(chatHistoryKey(id, spaceId));
    const prefix = spacePrefix(id, spaceId);
    removeMatching(key => key.startsWith(prefix));
  } catch {
    console.warn('Browser storage was unavailable during conversation cleanup.');
  }
}

export function clearDocumentChatHistory(userId: string | null | undefined, documentId: string) {
  const id = userId?.trim();
  if (!id) return;
  const prefix = ownerPrefix(id);
  try {
    // Pre-v2 records lack membership information.
    localStorage.removeItem(LEGACY_KEY);
    localStorage.removeItem(chatHistoryKey(id));
    removeMatching(key => {
      if (key.startsWith('spaceChat:' + encodeURIComponent(id) + ':')) return true;
      if (!key.startsWith(prefix)) return false;
      try {
        const sources = JSON.parse(key.slice(key.indexOf(':', prefix.length) + 1));
        return !Array.isArray(sources) || sources.some(pair => !Array.isArray(pair) || pair[0] === documentId);
      } catch {
        return true;
      }
    });
  } catch {
    console.warn('Browser storage was unavailable during document cleanup.');
  }
}

export function clearChatHistory(userId?: string | null) {
  const id = userId?.trim();
  try {
    localStorage.removeItem(LEGACY_KEY);
    if (!id) return;
    localStorage.removeItem(chatHistoryKey(id));
    const oldPrefix = 'spaceChat:' + encodeURIComponent(id) + ':';
    const prefix = ownerPrefix(id);
    removeMatching(key => key.startsWith(prefix) || key.startsWith(oldPrefix));
  } catch {
    console.warn('Browser storage was unavailable during sign-out.');
  }
}
