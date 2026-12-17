import { clearChatHistory } from './chatHistory';

export const flashcardKey = (owner: string) => `studysync_flashcards:${encodeURIComponent(owner)}`;
export const spacesKey = (owner: string) => `studySpaces:${owner}`;
export const sharedDeviceKey = (owner: string) => `clearOnSignOut:${encodeURIComponent(owner)}`;

export function clearStudyData(owner: string) {
  if (!owner) return;
  localStorage.removeItem(flashcardKey(owner));
  localStorage.removeItem(spacesKey(owner));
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
