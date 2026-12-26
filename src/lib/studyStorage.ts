import { clearChatHistory } from './chatHistory';
import { chatStyleKey } from './chatStyle';
import { clearReaderData } from './readerStorage';
import type { QuizAnswer, QuizQuestion } from '../domain/studyTypes';

export const flashcardKey = (owner: string) => `studysync_flashcards:${encodeURIComponent(owner)}`;
export const spacesKey = (owner: string) => `studySpaces:${owner}`;
export const sharedDeviceKey = (owner: string) => `clearOnSignOut:${encodeURIComponent(owner)}`;
export const recentKey = (owner: string) => `studyRecents:${encodeURIComponent(owner)}`;
export const cleanupKey = (owner: string) => `annotationCleanup:${encodeURIComponent(owner)}`;
const practiceKey = (owner: string) => `acadiraPractice:${encodeURIComponent(owner)}`;

export const practiceScopeKey = (documentId: string, version: string) =>
  JSON.stringify([documentId, version]);

export interface PracticeScope {
  owner: string;
  documentId: string;
  version: string;
}

/** A resumable quick-practice attempt. Answer keys stay on this device only. */
export interface PracticeDraft {
  questions: QuizQuestion[];
  index: number;
  answers: (QuizAnswer | null)[];
  draft: string;
  selected: string[];
  seconds: number;
}

const questionTypes = ['multiple-choice', 'multi-select', 'true-false', 'short-answer', 'fill-in-the-blank', 'math'];
const difficulties = ['easy', 'medium', 'hard', 'mixed'];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const validAnswer = (value: unknown): value is QuizAnswer =>
  typeof value === 'string' || (Array.isArray(value) && value.every(part => typeof part === 'string'));

function validQuestion(value: unknown): value is QuizQuestion {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.question === 'string' && value.question.length > 0 &&
    validAnswer(value.correctAnswer) && typeof value.explanation === 'string' &&
    typeof value.difficulty === 'string' && difficulties.includes(value.difficulty) &&
    typeof value.type === 'string' && questionTypes.includes(value.type) &&
    (value.options === undefined || (Array.isArray(value.options) && value.options.every(option => typeof option === 'string'))) &&
    (value.hint === undefined || typeof value.hint === 'string') &&
    (value.sourceIndexes === undefined || (Array.isArray(value.sourceIndexes) && value.sourceIndexes.every(index => Number.isInteger(index) && index >= 0))) &&
    (value.math === undefined || isRecord(value.math));
}

function validPracticeDraft(value: unknown): value is PracticeDraft {
  if (!isRecord(value)) return false;
  const { questions, index, answers, draft, selected, seconds } = value;
  return Array.isArray(questions) && questions.length > 0 && questions.every(validQuestion) &&
    typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < questions.length &&
    Array.isArray(answers) && answers.length === questions.length &&
    answers.every(answer => answer === null || validAnswer(answer)) &&
    typeof draft === 'string' &&
    Array.isArray(selected) && selected.every(value => typeof value === 'string') &&
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0;
}

function readPracticeMap(owner: string): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(practiceKey(owner));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) && !Array.isArray(parsed.questions) ? parsed : {};
  } catch {
    return {};
  }
}

export function savePractice(scope: PracticeScope, draft: PracticeDraft): boolean {
  if (!scope.owner || !scope.documentId || !scope.version || !validPracticeDraft(draft)) return false;
  try {
    if (localStorage.getItem(sharedDeviceKey(scope.owner)) === 'true') return false;
    const map = readPracticeMap(scope.owner);
    map[practiceScopeKey(scope.documentId, scope.version)] = draft;
    localStorage.setItem(practiceKey(scope.owner), JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function loadPractice(scope: PracticeScope): PracticeDraft | undefined {
  if (!scope.owner || !scope.documentId || !scope.version) return undefined;
  try {
    if (localStorage.getItem(sharedDeviceKey(scope.owner)) === 'true') return undefined;
    const draft = readPracticeMap(scope.owner)[practiceScopeKey(scope.documentId, scope.version)];
    return validPracticeDraft(draft) ? draft : undefined;
  } catch {
    return undefined;
  }
}

export function listPractice(owner: string): { scope: Omit<PracticeScope, 'owner'>; draft: PracticeDraft }[] {
  if (!owner) return [];
  try {
    if (localStorage.getItem(sharedDeviceKey(owner)) === 'true') return [];
    const entries: { scope: Omit<PracticeScope, 'owner'>; draft: PracticeDraft }[] = [];
    for (const [key, draft] of Object.entries(readPracticeMap(owner))) {
      if (!validPracticeDraft(draft)) continue;
      try {
        const parsed: unknown = JSON.parse(key);
        if (Array.isArray(parsed) && parsed.length === 2 &&
          typeof parsed[0] === 'string' && typeof parsed[1] === 'string' && parsed[1]) {
          entries.push({ scope: { documentId: parsed[0], version: parsed[1] }, draft });
        }
      } catch {
        // Ignore malformed scope keys from an earlier build.
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function clearPractice(owner: string, documentId: string) {
  if (!owner || !documentId) return;
  try {
    const map = readPracticeMap(owner);
    let changed = false;
    for (const key of Object.keys(map)) {
      try {
        const parsed: unknown = JSON.parse(key);
        if (Array.isArray(parsed) && parsed[0] === documentId) {
          delete map[key];
          changed = true;
        }
      } catch {
        delete map[key];
        changed = true;
      }
    }
    if (!changed) return;
    if (Object.keys(map).length) localStorage.setItem(practiceKey(owner), JSON.stringify(map));
    else localStorage.removeItem(practiceKey(owner));
  } catch {
    // Clearing optional draft state must not block deletion or sign-out.
  }
}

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
  localStorage.removeItem(practiceKey(owner));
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
