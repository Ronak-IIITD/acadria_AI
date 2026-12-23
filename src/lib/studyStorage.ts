import { clearChatHistory } from './chatHistory';
import { chatStyleKey } from './chatStyle';
import { clearReaderData } from './readerStorage';

export const flashcardKey = (owner: string) => `studysync_flashcards:${encodeURIComponent(owner)}`;
export const spacesKey = (owner: string) => `studySpaces:${owner}`;
export const sharedDeviceKey = (owner: string) => `clearOnSignOut:${encodeURIComponent(owner)}`;
export const recentKey = (owner: string) => `studyRecents:${encodeURIComponent(owner)}`;
export const cleanupKey = (owner: string) => `annotationCleanup:${encodeURIComponent(owner)}`;

export function savedIds(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(ids) && ids.every(id => typeof id === 'string' && id.length > 0)) return ids;
  } catch {
    // Optional reading history may be unavailable in a restricted browser.
  }
  return [];
}

export function clearStudyData(owner: string) {
  if (!owner) return;
  localStorage.removeItem(flashcardKey(owner));
  localStorage.removeItem(spacesKey(owner));
  localStorage.removeItem(recentKey(owner));
  localStorage.removeItem(cleanupKey(owner));
  localStorage.removeItem(chatStyleKey(owner));
  clearReaderData(owner);
  clearChatHistory(owner);
}

export function clearOnSignOut(owner?: string) {
  if (!owner) return;
  try {
    if (localStorage.getItem(sharedDeviceKey(owner)) === 'true') clearStudyData(owner);
    else clearChatHistory(owner);
  } catch {
    // Storage restrictions must never block signing out.
  }
}
