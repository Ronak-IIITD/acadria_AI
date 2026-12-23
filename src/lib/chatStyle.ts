export type StudyMode = 'default' | 'learning_guide' | 'socratic';
export type AnswerLength = 'concise' | 'standard' | 'detailed';

export interface ChatStyleSettings {
  studyMode: StudyMode;
  answerLength: AnswerLength;
  customInstructions: string;
}

export const MAX_CUSTOM_INSTRUCTIONS = 400;
export const DEFAULT_CHAT_STYLE: ChatStyleSettings = {
  studyMode: 'default', answerLength: 'standard', customInstructions: '',
};

const STUDY_MODES: StudyMode[] = ['default', 'learning_guide', 'socratic'];
const ANSWER_LENGTHS: AnswerLength[] = ['concise', 'standard', 'detailed'];

export const chatStyleKey = (owner: string) => `chatStyle:v1:${encodeURIComponent(owner)}`;
export const customInstructionsLength = (value: string) => Array.from(value).length;
export const validInstructions = (value: string) =>
  customInstructionsLength(value) <= MAX_CUSTOM_INSTRUCTIONS &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value);

export const hasCustomChatStyle = (style: ChatStyleSettings) =>
  style.studyMode !== 'default' || style.answerLength !== 'standard' || style.customInstructions.trim().length > 0;

function validStyle(value: unknown): value is ChatStyleSettings {
  if (!value || typeof value !== 'object') return false;
  const style = value as Record<string, unknown>;
  return STUDY_MODES.includes(style.studyMode as StudyMode) &&
    ANSWER_LENGTHS.includes(style.answerLength as AnswerLength) &&
    typeof style.customInstructions === 'string' &&
    validInstructions(style.customInstructions);
}

export function loadChatStyle(owner?: string | null): ChatStyleSettings {
  const id = owner?.trim();
  if (!id) return { ...DEFAULT_CHAT_STYLE };
  try {
    const stored = JSON.parse(localStorage.getItem(chatStyleKey(id)) ?? 'null');
    if (validStyle(stored)) {
      return { ...stored, customInstructions: stored.customInstructions.trim() };
    }
  } catch {
    // Ignore malformed or unavailable browser storage and use safe defaults.
  }
  return { ...DEFAULT_CHAT_STYLE };
}

export function saveChatStyle(owner: string | null | undefined, style: ChatStyleSettings): boolean {
  const id = owner?.trim();
  if (!id || !validStyle(style)) return false;
  try {
    localStorage.setItem(chatStyleKey(id), JSON.stringify({
      studyMode: style.studyMode,
      answerLength: style.answerLength,
      customInstructions: style.customInstructions.trim(),
    }));
    return true;
  } catch {
    return false;
  }
}
