import { z } from 'zod';
import { isSymbolic, millionths, studyTitle } from '../domain/studyTypes';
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
  left: measurement, right: measurement, operation: z.enum(['+', '−', 'linear', 'quadratic']),
}).refine(({ left, right }) => left.unit === right.unit && label(left) !== label(right));
export type Calculation = ReturnType<typeof calculation.parse>;

export function hasMathEvidence(questions: { math?: Calculation }[], sources: Source[]) {
  return questions.every(({ math }) => !math || cited([math.left, math.right], sources));
}

export function mathQuestion(math: Calculation) {
  const { left, right, operation } = math;
  const sourceIndexes = [...new Set([...left.sourceIndexes, ...right.sourceIndexes])];
  if (isSymbolic(math)) {
    const quadratic = operation === 'quadratic';
    const model = quadratic ? 'Scale the first value by x squared and the second by x.' :
      'Scale the first value by x and keep the second unchanged.';
    const question = `${line(left)}. ${line(right)}. ${model} Write their sum in ${left.unit} as an expression in x.`;
    const correctAnswer = quadratic ? `(${left.value})*x^2 + (${right.value})*x` : `(${left.value})*x + (${right.value})`;
    const explanation = `Multiply each measurement by its scale factor, then add: ${correctAnswer}.`;
    return { type: 'math' as const, difficulty: 'medium' as const, math, question, correctAnswer, explanation, sourceIndexes };
  }
  const a = millionths(left.value)!;
  const b = millionths(right.value)!;
  const result = operation === '+' ? a + b : a - b;
  const digits = (result < 0n ? -result : result).toString().padStart(7, '0');
  const fraction = digits.slice(-6).replace(/0+$/, '');
  const correctAnswer = (result < 0n ? '-' : '') + digits.slice(0, -6) + (fraction ? `.${fraction}` : '');
  const question = `${line(left)}. ${line(right)}. Calculate (${left.value}) ${operation} (${right.value}) in ${left.unit}.`;
  const explanation = `(${left.value}) ${operation} (${right.value}) = ${correctAnswer} ${left.unit}.`;
  return { type: 'math' as const, difficulty: 'easy' as const, question, math, correctAnswer, explanation, sourceIndexes };
}

export function mathKey(questions: { question: string; explanation: string }[]) {
  return questions.map(q => `${q.question}\n${q.explanation}`).join('\n\n');
}

export function mathQuiz(draft: Draft, rows: Row[], symbolic = false): Draft {
  const questions = [];
  // Pair the last row with its predecessor for odd counts. At most 12 questions fit the attempt budget.
  for (let i = 0; i < rows.length; i += 2) {
    const rightIndex = Math.min(i + 1, rows.length - 1);
    const pair = { left: rows[rightIndex - 1], right: rows[rightIndex] };
    questions.push(mathQuestion({ ...pair, operation: symbolic ? 'linear' : '+' }),
      mathQuestion({ ...pair, operation: symbolic ? 'quadratic' : '−' }));
  }
  return { kind: 'quiz', title: studyTitle(`${symbolic ? 'Symbolic math' : 'Math'}: ${draft.title}`),
    sources: draft.sources, data: { questions },
    body: mathKey(questions) };
}
