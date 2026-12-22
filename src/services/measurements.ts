import { z } from 'zod';
import { millionths } from '../domain/studyTypes';
import type { Draft, Source } from './library';

const measurement = z.object({
  heading: z.string().min(1).refine(s => s.trim() === s && [...s].length <= 100 && !/[:\r\n]/.test(s)),
  value: z.string().refine(s => /^-?(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$/.test(s)),
  unit: z.string().min(1).refine(s => [...s].length <= 24 && !/[\s:]/.test(s)),
  sourceIndexes: z.array(z.number().int().nonnegative()).min(1).max(1),
});
type Row = ReturnType<typeof measurement.parse>;
const table = z.object({ rows: z.array(measurement).min(2).max(12) });
const label = (r: Row) => r.heading.toLowerCase().replace(/\s+/g, ' ');
const line = (r: Row) => `${r.heading}: ${r.value} ${r.unit}`;

function cited(rows: Row[], sources: Source[]) {
  let previousSource = -1;
  let previousLine = -1;
  for (const row of rows) {
    const source = row.sourceIndexes[0];
    const position = sources[source]?.quote?.split(/[\r\n]/).indexOf(line(row)) ?? -1;
    if (row.unit !== rows[0].unit || position < 0 || source < previousSource ||
        (source === previousSource && position <= previousLine)) return false;
    previousSource = source;
    previousLine = position;
  }
  return true;
}

export function verifiedRows(draft: Draft) {
  const rows = table.safeParse(draft.data).data?.rows;
  if (rows && new Set(rows.map(label)).size === rows.length && rows.map(line).join('\n\n') === draft.body &&
      cited(rows, draft.sources)) return rows;
}

export const calculation = z.object({
  left: measurement, right: measurement, operation: z.enum(['+', '−']),
}).refine(({ left, right }) => left.unit === right.unit && label(left) !== label(right));
export type Calculation = ReturnType<typeof calculation.parse>;

export function hasMathEvidence(questions: { math?: Calculation }[], sources: Source[]) {
  return questions.every(({ math }) => !math || cited([math.left, math.right], sources));
}

export function mathQuestion(math: Calculation) {
  const { left, right, operation } = math;
  const a = millionths(left.value)!;
  const b = millionths(right.value)!;
  const result = operation === '+' ? a + b : a - b;
  const digits = (result < 0n ? -result : result).toString().padStart(7, '0');
  const fraction = digits.slice(-6).replace(/0+$/, '');
  const correctAnswer = (result < 0n ? '-' : '') + digits.slice(0, -6) + (fraction ? `.${fraction}` : '');
  const question = `${line(left)}. ${line(right)}. Calculate (${left.value}) ${operation} (${right.value}) in ${left.unit}.`;
  const explanation = `(${left.value}) ${operation} (${right.value}) = ${correctAnswer} ${left.unit}.`;
  return { type: 'math' as const, difficulty: 'easy' as const, question, math, correctAnswer, explanation,
    sourceIndexes: [...new Set([...left.sourceIndexes, ...right.sourceIndexes])] };
}

export function mathKey(questions: { question: string; explanation: string }[]) {
  return questions.map(q => `${q.question}\n${q.explanation}`).join('\n\n');
}

export function mathQuiz(draft: Draft, rows: Row[]): Draft {
  const questions = [];
  // Pair the last row with its predecessor for odd counts. At most 12 questions fit the attempt budget.
  for (let i = 0; i < rows.length; i += 2) {
    const rightIndex = Math.min(i + 1, rows.length - 1);
    const pair = { left: rows[rightIndex - 1], right: rows[rightIndex] };
    questions.push(mathQuestion({ ...pair, operation: '+' }), mathQuestion({ ...pair, operation: '−' }));
  }
  return { kind: 'quiz', title: `Math: ${draft.title}`.slice(0, 200), sources: draft.sources, data: { questions },
    body: mathKey(questions) };
}
