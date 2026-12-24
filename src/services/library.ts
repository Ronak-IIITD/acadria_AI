import { z } from 'zod';
import type { ChatMessage, SourceReference, StudyFile } from '../types';
import { blankLimit, isCorrectAnswer, studyTitle, type gradeQuiz, type QuizQuestion } from '../domain/studyTypes';
import { canStudy } from '../lib/documentStatus';
import { calculation, hasMathEvidence, mathQuestion } from './measurements';
import { getClerkToken } from '../lib/clerkToken';
import { apiError } from './apiError';

export const formats = {
  guide: 'Study guide', quiz: 'Quiz', cards: 'Flashcards', summary: 'Summary', takeaways: 'Key takeaways',
  plan: 'Lesson plan', glossary: 'Glossary', faq: 'FAQ', outline: 'Outline', timeline: 'Timeline',
  comparison: 'Comparison', slides: 'Slides', mindmap: 'Mind map', podcast: 'Podcast script',
  table: 'Data table and charts', venn: 'Venn diagram', scientific: 'Scientific diagram',
};
export const labels = { ...formats, note: 'Note', task: 'Task', attempt: 'Quiz result', exam: 'Timed test', space: 'Space backup' };
export type Source = SourceReference & { document_id: string };
export type Draft = {
  kind: keyof typeof labels;
  title: string;
  body: string;
  sources: Source[];
  data?: Record<string, unknown>;
};
export type Item = Draft & {
  id: string; revision: number; created_at: string; updated_at: string; shared: boolean;
  edit_shared?: boolean;
  job?: { status: 'running' | 'completed' | 'failed' | 'cancelled'; attempt: number; error?: string };
};
export type CollaborativeNote = Pick<Item, 'title' | 'body' | 'revision'>;

const indexes = z.array(z.number().int().nonnegative()).optional();
const selections = z.array(z.string().min(1)).max(8).refine(values => new Set(values).size === values.length);
const validBlank = (text: string) => !/[\r\n]/.test(text) && [...text].length <= blankLimit;
export const question = z.object({
  type: z.enum(['true-false', 'short-answer', 'multiple-choice', 'multi-select', 'fill-in-the-blank', 'math']), difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
  math: calculation.optional(),
  question: z.string().min(1), correctAnswer: z.union([z.string().min(1), selections]), explanation: z.string(),
  hint: z.string().min(1).optional(), selected: selections.optional(),
  response: z.string().refine(validBlank).optional(),
  options: z.array(z.string().min(1)).nullish(), sourceIndexes: indexes,
}).refine(({ type, question, options, correctAnswer, selected, response, math, sourceIndexes, explanation }) => {
  if (type === 'math') {
    if (!math || !calculation.safeParse(math).success || options || selected || !sourceIndexes) return false;
    const expected = mathQuestion(math);
    return correctAnswer === expected.correctAnswer && question === expected.question &&
      explanation === expected.explanation && sourceIndexes.join() === expected.sourceIndexes.join();
  }
  if (math) return false;
  if (response !== undefined && type !== 'fill-in-the-blank') return false;
  if (selected && (type !== 'multi-select' || !selected.every(value => options?.includes(value)))) return false;
  if (type === 'multi-select') {
    return Array.isArray(correctAnswer) && !!options && options.length <= 8 &&
      correctAnswer.length >= 2 && correctAnswer.length < options.length &&
      options.every(value => value.trim()) && new Set(options.map(value => value.trim())).size === options.length &&
      correctAnswer.every(value => options.includes(value));
  }
  if (typeof correctAnswer !== 'string') return false;
  if (type === 'fill-in-the-blank') {
    const gaps = question.match(/_{3,}/g);
    return gaps?.length === 1 && gaps[0] === '___' && !!question.replace('___', '').trim() &&
      !options?.length && !!correctAnswer.trim() && !correctAnswer.includes('___') && validBlank(correctAnswer);
  }
  if (type === 'multiple-choice') return !!options && options.length >= 2 && options.includes(correctAnswer);
  return type !== 'true-false' || ['True', 'False'].includes(correctAnswer);
});
export const quizData = z.object({ questions: z.array(question).min(1).refine(questions =>
  !questions.some(q => q.math) || (questions.length <= 12 && questions.every(q => q.math))) });
export const examData = quizData.extend({
  started: z.number().int(), deadline: z.number().int(), answers: z.array(z.union([z.string(), selections])),
}).refine(e => e.deadline > e.started && e.answers.length === e.questions.length &&
  e.answers.every((answer, i) => e.questions[i].type === 'multi-select'
    ? Array.isArray(answer) && answer.every(value => e.questions[i].options?.includes(value))
    : typeof answer === 'string' && (!['fill-in-the-blank', 'math'].includes(e.questions[i].type) || validBlank(answer))));
export const attemptData = z.object({
  score: z.number().int().nonnegative(), total: z.number().int().positive(),
  seconds: z.number().int().nonnegative(), missed: z.array(question),
  unknown: z.number().int().nonnegative().optional(),
  correct: z.array(z.string()).optional(),
}).refine(a => {
  if (a.score + a.missed.length !== a.total || (a.correct && a.correct.length !== a.score)) return false;
  const correct = new Set(a.correct?.map(text => text.trim()));
  return a.missed.every(q => !correct.has(q.question.trim()) &&
    (q.type !== 'math' || (q.response !== undefined && !isCorrectAnswer(q, q.response))));
});
export const sectionsData = z.object({
  sections: z.array(z.object({ heading: z.string(), text: z.string(), sourceIndexes: indexes })).min(1),
});
export const deckData = z.object({
  cards: z.array(z.object({
    front: z.string().min(1), back: z.string().min(1), sourceIndexes: indexes,
    interval: z.number().positive().optional(), repetitions: z.number().int().nonnegative().optional(),
    easeFactor: z.number().positive().optional(), nextReviewDate: z.string().optional(),
  })).min(1),
});

export const fileSource = (file: StudyFile): Source => ({
  document_id: file.id, title: file.name, source_version: file.sourceVersion,
});

export function draftFromChat(message: ChatMessage): Draft {
  const refs = new Map<string, number>();
  const sources: Source[] = [];
  for (const ref of message.sources ?? []) {
    if (typeof ref === 'string' || !ref.document_id) continue;
    const { document_id, source_version, title, page_index, page, quote, evidence_id } = ref;
    sources.push({ document_id, source_version, title, page_index: page_index ?? (page ? page - 1 : undefined),
      quote: quote?.slice(0, 2000) });
    if (evidence_id) refs.set(evidence_id, sources.length);
  }
  const body = message.blocks?.map(block => block.value + (block.citation_ids ?? [])
    .filter(id => refs.has(id)).map(id => ` [${refs.get(id)}]`).join('')).join('\n\n') || message.text;
  return { kind: 'note', title: body.trim().split('\n')[0].slice(0, 90) || 'Tutor note', body, sources };
}

export type Attempt = ReturnType<typeof gradeQuiz>;

export function practiceHistory(items: Item[], today = new Date()) {
  const seen = new Set<string>();
  const days = new Set<string>();
  let score = 0;
  let total = 0;
  // Library order is newest first. A later successful retry clears that exact question from review.
  const attempts = items.flatMap(entry => {
    if (entry.kind !== 'attempt') return [];
    const result = attemptData.safeParse(entry.data);
    if (!result.success || !hasMathEvidence(result.data.missed, entry.sources)) return [];
    const data = result.data;
    score += data.score;
    total += data.total;
    const completed = new Date(entry.updated_at);
    if (Number.isFinite(completed.getTime())) days.add(completed.toDateString());
    const scope = [...new Set(entry.sources.map(s => JSON.stringify([s.document_id, s.source_version])))].sort();
    const key = (text: string) => JSON.stringify([scope, text.trim()]);
    const unresolved = data.missed.filter(q => !seen.has(key(q.question)));
    for (const q of data.missed) seen.add(key(q.question));
    for (const text of data.correct ?? []) seen.add(key(text));
    return [{ entry, ...data, unresolved }];
  });
  // Walk local calendar days so a daylight-saving change cannot break the streak.
  const cursor = new Date(today);
  cursor.setHours(12, 0, 0, 0);
  if (!days.has(cursor.toDateString())) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(cursor.toDateString())) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { attempts, score, total, days: days.size, streak };
}
type SavedQuestion = z.infer<typeof question>;
type TutorQuestion = Pick<SavedQuestion, 'question' | 'correctAnswer' | 'explanation' | 'selected' | 'response'>;

const sameSource = (a: Source, b: Source) =>
  a.document_id === b.document_id && (a.source_version ?? undefined) === (b.source_version ?? undefined);

export function questionSources(question: Pick<QuizQuestion, 'sourceIndexes'>, sources: Source[], files: StudyFile[]) {
  const refs = question.sourceIndexes === undefined ? sources : question.sourceIndexes.map(index => sources[index]);
  if (!refs.length) return null;
  const present: Source[] = [];
  for (const ref of refs) {
    if (!ref) return null;
    present.push(ref);
  }
  const unique = present.filter((ref, index) => present.findIndex(other => sameSource(other, ref)) === index);
  return unique.every(ref => files.some(file => canStudy(file) && file.id === ref.document_id &&
    (file.sourceVersion ?? undefined) === (ref.source_version ?? undefined))) ? unique : null;
}

function clipText(text: string, limit: number) {
  if (text.length <= limit) return text;
  let output = '';
  for (const char of text) {
    if (output.length + char.length > limit - 1) break;
    output += char;
  }
  return `${output}…`;
}

export type ReviewTopic = { key: string; source: Source; page?: number; count: number; questions: string[] };

export function reviewTopics(attempts: ReturnType<typeof practiceHistory>['attempts'], ready: StudyFile[], limit = 2) {
  const topics = new Map<string, ReviewTopic>();
  for (const { entry, unresolved } of attempts) {
    for (const question of unresolved) {
      const refs = questionSources(question, entry.sources, ready);
      if (!refs) continue;
      const source = refs[0];
      const page = Number.isInteger(source.page_index) && source.page_index! >= 0 ? source.page_index! + 1
        : Number.isInteger(source.page) && source.page! >= 1 ? source.page! : undefined;
      const key = JSON.stringify([source.document_id, source.source_version ?? null, page ?? null]);
      const text = question.question.trim();
      const topic = topics.get(key) ?? { key, source, page, count: 0, questions: [] };
      if (topic.questions.includes(text)) continue;
      topic.count++;
      topic.questions.push(text);
      topics.set(key, topic);
    }
  }
  return [...topics.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

export function mistakePrompt(question: TutorQuestion, title = '', limit = 2000) {
  const key = Array.isArray(question.correctAnswer) ? question.correctAnswer.join('; ') : question.correctAnswer;
  const response = question.selected !== undefined
    ? question.selected.join(', ') || '(none)'
    : question.response !== undefined ? question.response || '(blank)' : '';
  const from = title.trim() ? ` from "${clipText(title.trim(), 120)}"` : '';
  const parts = [
    `Help me understand a quiz question I missed${from}.`,
    `Question: ${clipText(question.question.trim(), 600)}`,
    response ? `My answer: ${clipText(response, 200)}` : '',
    `Saved answer: ${clipText(key, 300)}`,
    question.explanation.trim() ? `Saved explanation: ${clipText(question.explanation.trim(), 400)}` : '',
    'Explain the concept step by step using only my selected sources. If they do not support the saved answer, say so. Cite the passages you use.',
  ].filter(Boolean);
  return clipText(parts.join('\n'), limit);
}

export function attemptDraft(title: string, sources: Source[], attempt: Attempt): Draft {
  const { score, total, seconds, missed } = attempt;
  return { kind: 'attempt', title: studyTitle(title), sources, data: attempt,
    body: [`${score}/${total} correct · ${seconds}s`, ...missed.map(q => [
      q.question,
      ...(q.selected ? [`Selected: ${q.selected.join('\nSelected: ') || 'None'}`] : []),
      ...(q.response !== undefined ? [`Your answer: ${q.response || 'No answer'}`] : []),
      ...[q.correctAnswer].flat().map(value => `Answer: ${value}`),
      q.explanation,
    ].join('\n'))].join('\n\n') };
}

const base = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';
export function request(path: string, method: 'DELETE'): Promise<void>;
export function request<T>(path: string, method?: 'GET' | 'POST' | 'PUT', body?: unknown, signal?: AbortSignal): Promise<T>;
export async function request(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<unknown> {
  const deadline = AbortSignal.timeout(30000);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const token = await getClerkToken();
  if (!token) throw new Error('Sign in again to use Study Studio.');
  try {
    const response = await fetch(`${base}/api/${path}`, {
      method, signal: combined, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await apiError(response, 'Could not complete this action. Try again.');
      throw Object.assign(error, { status: response.status });
    }
    return response.status === 204 ? undefined : await response.json();
  } catch (error) {
    if (deadline.aborted) throw new Error('Request timed out. Check your library before retrying; changes may have been saved.');
    throw error;
  }
}

export function saveItem(draft: Draft, previous?: Item) {
  const { kind, title, body, sources, data } = draft;
  const payload = { kind, title, body, sources, data };
  return previous
    ? request<Item>(`library/${previous.id}`, 'PUT', { ...payload, revision: previous.revision })
    : request<Item>('library', 'POST', payload);
}
