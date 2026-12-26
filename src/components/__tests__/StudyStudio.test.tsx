import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import StudyStudio from '../StudyStudio';
import { mathQuestion, mathQuiz } from '../../services/measurements';
import { gradeQuiz, millionths } from '../../domain/studyTypes';
import { draftFromChat, practiceHistory, attemptData, attemptDraft, examData, quizData,
  mistakePrompt, questionSources, reviewTopics } from '../../services/library';

vi.mock('../../lib/clerkToken', () => ({ getClerkToken: async () => 'test-session' }));
const source = { document_id: 'one', source_version: 'v1', title: 'Notes.pdf', page_index: 1, quote: 'Willow' };
const files = [{ id: 'one', name: source.title, type: 'PDF' as const, size: 1, content: '', sourceVersion: 'v1' }];
const props = { files, selected: files, onClose: vi.fn(), onSource: vi.fn() };
const note = { kind: 'note' as const, title: 'My note', body: 'Compare sites', sources: [source] };
const saved = { ...note, id: 'a', revision: 1, shared: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const table = { ...saved, kind: 'table' as const, title: 'Mass change', body: 'Willow: -3.20 g\n\nOak: 0 g',
  sources: [{ ...source, quote: 'Willow: -3.20 g\nOak: 0 g' }],
  data: { rows: [{ heading: 'Willow', value: '-3.20', unit: 'g', sourceIndexes: [0] },
    { heading: 'Oak', value: '0', unit: 'g', sourceIndexes: [0] }] } };

const masses = { ...table, body: 'Willow: 0.10 g\n\nOak: 0.20 g',
  sources: [{ ...source, quote: 'Willow: 0.10 g' }, { ...source, page_index: 2, quote: 'Oak: 0.20 g' }],
  data: { rows: table.data.rows.map((r, i) => ({ ...r, value: i ? '0.20' : '0.10', sourceIndexes: [i] })) } };

it('keeps six-place sums exact at the measurement limit and counts skipped answers', () => {
  const [left, right] = masses.data.rows.map(row => ({ ...row, value: '999999999.999999' }));
  const sum = { ...mathQuestion({ left, right, operation: '+' }), id: 's' };
  const difference = { ...mathQuestion({ left, right, operation: '−' }), id: 'd' };
  expect(sum.correctAnswer).toBe('1999999999.999998');
  expect(gradeQuiz([sum, difference], ['1999999999.999998', '-0.000000'], 1).score).toBe(2);
  expect(gradeQuiz([sum, difference], ['1999999999.999999', ' '], 1)).toMatchObject({
    score: 0, unknown: 1, missed: [{ response: '1999999999.999999' }, { response: '' }],
  });
  for (const value of ['.', 'NaN', 'Infinity', '0x10', '1/2', '1e4', '1.0000001', '1,5', '2 g', '00000000000']) {
    expect(millionths(value)).toBeUndefined();
  }
});

it.each([false, true])('fits worst-case math submissions inside the 64 KiB library data limit (symbolic: %s)', symbolic => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...masses.data.rows[0],
    heading: '🌿'.repeat(99) + String.fromCharCode(65 + i), unit: '🌱'.repeat(24), value: '-999999999.999999' }));
  const { questions } = quizData.parse(mathQuiz(masses, rows, symbolic).data);
  const attempt = gradeQuiz(questions.map((q, i) => ({ ...q, options: undefined, id: String(i) })),
    questions.map(() => '字'.repeat(120)), 3);
  expect(new TextEncoder().encode(JSON.stringify(attempt)).length).toBeLessThanOrEqual(65536);
  expect(questions.length).toBeLessThanOrEqual(12);
  expect(questions.at(-1)?.question).toContain(rows.at(-1)!.heading);
  const odd = quizData.parse(mathQuiz(masses, rows.slice(0, 3)).data).questions;
  expect(odd).toHaveLength(4);
  expect(odd[2].math).toMatchObject({ left: rows[1], right: rows[2] });
});

it('rejects a conflicting answer key and an equivalent answer stored as missed', () => {
  const draft = mathQuiz(masses, masses.data.rows);
  const [sum] = quizData.parse(draft.data).questions;
  expect(attemptData.safeParse({ score: 0, total: 1, seconds: 1, missed: [{ ...sum, response: '0.300' }] }).success).toBe(false);
  render(<StudyStudio {...props} initial={{ ...saved, ...draft, body: '0.1 + 0.2 = 9' }} />);
  expect(screen.queryByText('Download answer key')).toBeNull();
  expect(screen.queryByText('Start quiz')).toBeNull();
});

it('keeps Unicode titles intact when symbolic quizzes become attempts and timed tests', async () => {
  const quiz = mathQuiz({ ...masses, title: '🌿'.repeat(200) }, masses.data.rows, true);
  const [first] = quizData.parse(quiz.data).questions;
  const result = gradeQuiz([{ ...first, options: undefined, id: 'a' }], [''], 0);
  expect(attemptDraft(quiz.title, quiz.sources, result).title).toBe(quiz.title);
  const request = vi.fn(async (_url, init) => json({ ...saved, ...JSON.parse(init.body) }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial={{ ...saved, ...quiz }} />);
  await click('Start timed test');
  await screen.findByRole('timer');
  expect(JSON.parse(request.mock.calls[0][1].body).title).toBe([...`Timed test: ${quiz.title}`].slice(0, 200).join(''));
});

it('rejects inconsistent symbolic attempt histories before they clear other review items', () => {
  const [linear, quadratic] = quizData.parse(mathQuiz(masses, masses.data.rows, true).data).questions;
  const missed = [{ ...linear, response: 'x+5' }];
  expect(attemptData.safeParse({ score: 0, total: 1, seconds: 1, missed, correct: [quadratic.question] }).success).toBe(false);
  expect(attemptData.safeParse({ score: 1, total: 2, seconds: 1, missed, correct: [linear.question] }).success).toBe(false);
});

it.each(['quiz', 'exam'] as const)('withholds a %s when one cited measurement is unavailable', kind => {
  const [left, right] = masses.data.rows;
  const questions = [mathQuestion({ left, right, operation: '+' })];
  render(<StudyStudio {...props} initial={{ ...saved, kind, sources: [masses.sources[0]],
    data: { questions, started: 1, deadline: 2, answers: [''] } }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/incomplete/);
  expect(screen.queryByText(/Start quiz|Resume test/)).toBeNull();
});

it.each([[false, false], [true, false], [false, true], [true, true]])(
  'derives a private math quiz, grades and restores missed work (timed: %s, symbolic: %s)', async (timed, symbolic) => {
  let item: import('../../services/library').Item;
  const request = vi.fn(async (_url, init) => {
    if (init.method === 'GET') return json({ items: [item] });
    item = { ...saved, ...JSON.parse(init.body), revision: 1 };
    return json(item);
  });
  vi.stubGlobal('fetch', request);
  const view = render(<StudyStudio {...props} initial={masses} />);
  await click(symbolic ? 'Create symbolic math quiz' : 'Create math quiz');
  await screen.findByText('Start timed test');
  const created = JSON.parse(request.mock.calls[0][1].body);
  expect(created).toMatchObject({ kind: 'quiz', sources: masses.sources });
  const [sum, difference] = created.data.questions;
  expect(sum).toMatchObject({ type: 'math', sourceIndexes: [0, 1] });
  if (symbolic) {
    expect(sum.math.operation).toBe('linear');
    expect(difference.math.operation).toBe('quadratic');
    expect(attemptData.safeParse({ score: 0, total: 1, seconds: 2, missed: [{ ...sum, response: '(x+2)/10' }] }).success).toBe(false);
    expect(gradeQuiz([{ ...sum, id: 'q' }], [''], 1)).toMatchObject({ unknown: 1, score: 0 });
  } else {
    expect(sum.correctAnswer).toBe('0.3');
    expect(difference.correctAnswer).toBe('-0.1');
  }
  for (const change of [{ correctAnswer: '0.31' }, { correctAnswer: 'NaN' }, { question: 'Different problem' },
    { options: ['3'] }, { sourceIndexes: [0] }, { math: undefined },
    { math: { ...sum.math, left: { ...sum.math.left, value: 'NaN' } } }]) {
    expect(quizData.safeParse({ questions: [{ ...sum, ...change }] }).success).toBe(false);
  }
  await click(timed ? 'Start timed test' : 'Start quiz');
  const name = (i: number) => symbolic ? `Expression ${i} in x` : `Numeric answer ${i} in g`;
  const field = (i: number) => screen.getByRole('textbox', { name: name(i) });
  const enter = (i: number, value: string) => fireEvent.change(field(i), { target: { value } });
  expect(await screen.findByRole('textbox', { name: name(1) })).toHaveAccessibleDescription(
    symbolic ? /equivalent.*factored/i : /exact.*decimal/i);
  expect(screen.queryByText(sum.explanation)).toBeNull();
  enter(1, symbolic ? 'x/(x-1)' : '3e-1');
  expect(field(1)).toHaveAttribute('aria-invalid', 'true');
  if (!timed) expect(screen.getByText('Submit Answer')).toBeDisabled();
  const correct = symbolic ? ' (x+2)/10 ' : ' +00.3000 ';
  enter(1, correct);
  if (timed) {
    const deadline = item!.data as { deadline: number };
    await click('Save and close');
    await screen.findByText('Resume test');
    view.unmount();
    render(<StudyStudio {...props} />);
    await click(item!.title);
    await click('Resume test');
    expect(field(1)).toHaveValue(correct);
    expect(item!.data).toMatchObject({ deadline: deadline.deadline });
    expect(screen.queryByText(sum.explanation)).toBeNull();
  } else {
    await click('Submit Answer');
    expect(screen.getByText('Correct!')).toBeVisible();
    expect(screen.getByText(sum.explanation)).toBeVisible();
    expect(screen.getByText('Open Notes.pdf, page 3')).toBeVisible();
    await click('Next Question');
  }
  const wrong = symbolic ? 'x*(x+3)/10' : '-0.100001';
  enter(2, wrong);
  if (timed) {
    await click('Submit test');
    await screen.findByText(/1\/2 correct/);
    await click('Progress');
    await click('Practice missed (1)');
  } else {
    await click('Submit Answer');
    expect(screen.getByText('Incorrect')).toBeVisible();
    await click('Finish Quiz');
    await click('Retry missed (1)');
  }
  expect(item!.kind).toBe('attempt');
  expect(attemptData.parse(item!.data)).toMatchObject({ score: 1, unknown: 0,
    missed: [{ response: wrong, sourceIndexes: [0, 1] }] });
  expect(field(1)).toHaveValue('');
  enter(1, symbolic ? 'x(x+2)/10' : '−.10');
  await click('Submit Answer');
  expect(screen.getByText('Correct!')).toBeVisible();
});

const branches = [
  { heading: 'Roots', text: 'Roots absorb water.', sourceIndexes: [1] },
  { heading: 'Leaves', text: 'Leaves release water.', sourceIndexes: [0, 2] },
];
const mindmap = { ...saved, kind: 'mindmap' as const, title: 'Water in plants',
  body: branches.map(b => `${b.heading}\n${b.text}`).join('\n\n'), data: { sections: branches },
  sources: ['Transpiration', 'Absorption', 'Stomata'].map(quote => ({ ...source, quote })) };

it('expands concept graph branches by keyboard and traces only their cited passages on the same page', async () => {
  const user = userEvent.setup();
  render(<StudyStudio {...props} initial={mindmap} />);
  const graph = within(screen.getByRole('region', { name: 'Concept graph: Water in plants' }));
  const roots = graph.getByRole('button', { name: 'Roots', expanded: false });
  roots.focus();
  await user.keyboard('{Enter}');
  expect(roots).toHaveAttribute('aria-expanded', 'true');
  expect(graph.getByText(branches[0].text)).toBeVisible();
  expect(graph.getByText('Absorption')).toBeVisible();
  expect(graph.queryByText('Transpiration')).toBeNull();
  await user.keyboard(' ');
  expect(roots).toHaveFocus();
  expect(roots).toHaveAttribute('aria-expanded', 'false');
  await click('Leaves');
  expect(graph.getByText('Transpiration')).toBeVisible();
  expect(graph.getByText('Stomata')).toBeVisible();
  expect(graph.queryByText('Absorption')).toBeNull();
  await click('Open Notes.pdf, page 2, reference 3');
  expect(props.onSource).toHaveBeenCalledWith(mindmap.sources[2]);
});

it.each([
  ...[undefined, [], [1, 9], [1, 1]].map(sourceIndexes => ({
    data: { sections: [{ ...branches[0], sourceIndexes }, branches[1]] },
  })),
  { body: `${mindmap.body} (edited)` },
  { sources: [{ ...source, quote: '' }, ...mindmap.sources.slice(1)] },
])('keeps text without inventing graph edges for invalid evidence %#', change => {
  render(<StudyStudio {...props} initial={{ ...mindmap, ...change }} />);
  expect(screen.queryByRole('region', { name: /Concept graph/ })).toBeNull();
  expect(screen.getByText(/^Roots Roots absorb water/)).toBeVisible();
  expect(screen.getByText('Absorption')).toBeVisible();
});

const melting = 'Ice -> melts into -> Liquid water';
const evaporation = 'Liquid water -> evaporates into -> Water vapor';
const deposition = 'Water vapor -> deposits as -> Ice';
function processDiagram(lines: string[]) {
  return { ...saved, title: 'Changes of state', kind: 'scientific' as const,
    body: lines.join('\n\n'), sources: lines.map((quote, page_index) => ({ ...source, quote, page_index })) };
}

it('creates a cited process diagram and restores the labeled arrows and text after saving', async () => {
  const item = processDiagram([melting, evaporation]);
  const request = vi.fn().mockResolvedValueOnce(json({ ...item, job: { status: 'completed', attempt: 1 } }))
    .mockResolvedValueOnce(json(item)).mockResolvedValueOnce(json({ items: [item] }));
  vi.stubGlobal('fetch', request);
  const view = render(<StudyStudio {...props} initial="Create" />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'scientific' } });
  expect(screen.queryByLabelText('Difficulty')).toBeNull();
  await click('Generate');
  const diagram = { name: 'Scientific process: 2 steps from Ice to Water vapor' };
  expect(await screen.findByRole('img', diagram)).toHaveTextContent('melts into');
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ kind: 'scientific', count: 1,
    document_ids: ['one'], source_versions: { one: 'v1' } });
  await click('Save to library');
  await screen.findByText('Duplicate');
  view.unmount();
  render(<StudyStudio {...props} />);
  await click(item.title);
  expect(screen.getByRole('img', diagram)).toHaveTextContent('evaporates into');
  const steps = screen.getByRole('list', { name: 'Process steps' });
  expect(steps).toHaveTextContent('Ice melts into Liquid water');
  expect(steps).toHaveTextContent('Liquid water evaporates into Water vapor');
  expect(screen.getByText(evaporation)).toBeVisible();
  await click('Open Notes.pdf, page 2');
  expect(props.onSource).toHaveBeenCalledWith(item.sources[1]);
});

it('shows scientific sources in processing order when selections change', async () => {
  const selected = ['Second', 'First'].map(name => ({ ...files[0], id: name, name }));
  const request = vi.fn().mockResolvedValue(json({ ...processDiagram([melting, evaporation]),
    job: { status: 'completed', attempt: 1 } }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial="Create" files={selected} selected={selected} />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'scientific' } });
  const order = () => screen.getByRole('list', { name: 'Source order' }).textContent;
  expect(order()).toBe('SecondFirst');
  fireEvent.click(screen.getByLabelText('Second'));
  fireEvent.click(screen.getByLabelText('Second'));
  expect(order()).toBe('FirstSecond');
  await click('Generate');
  expect(JSON.parse(request.mock.calls[0][1].body).document_ids).toEqual(['First', 'Second']);
  await screen.findByText('Save to library');
});

it('shows a return to the starting state only for a closed cycle', () => {
  render(<StudyStudio {...props} initial={processDiagram([melting, evaporation, deposition])} />);
  expect(screen.getByRole('img', { name: 'Scientific cycle: 3 steps returning to Ice' })).toHaveTextContent('deposits as');
  expect(screen.getByRole('list', { name: 'Process steps' })).toHaveTextContent('Water vapor deposits as Ice');
});

it('accepts a twelve-step process including long Unicode labels', () => {
  const item = processDiagram(Array.from({ length: 12 }, (_, i) => `${i} -> ${'🧊'.repeat(60)} -> ${i + 1}`));
  render(<StudyStudio {...props} initial={item} />);
  expect(screen.getByRole('img', { name: 'Scientific process: 12 steps from 0 to 12' })).toBeVisible();
});

it.each([
  { sources: [] }, { body: 'Changed' }, { sources: processDiagram([evaporation, melting]).sources },
  ...[[], [melting], [melting, melting], [melting, 'Liquid water -> remains -> Liquid water'],
    [melting, 'liquid water -> evaporates into -> Gas'], [melting, 'Liquid water ->  -> Gas'],
    [melting, 'Liquid water -> turns  into -> Gas'], [melting, 'Liquid water -> becomes -> Gas -> Plasma'],
    [melting, evaporation, 'Water vapor -> condenses into -> Liquid water'],
    [melting, evaporation, deposition, melting], [melting, 'Liquid water -> contains -> <img>'],
    [melting, 'Liquid water -> contains -> A\u202eB'], [melting, 'Liquid water -> contains -> A\nB'],
    [melting, 'Liquid water -> \u2060 -> Gas'], [melting, 'Liquid water -> \u200d\ufe0f -> Gas'],
    [melting, `Liquid water -> ${'a'.repeat(61)} -> Gas`],
    Array.from({ length: 13 }, (_, i) => `${i} -> becomes -> ${i + 1}`),
  ].map(processDiagram),
])('withholds a scientific diagram when the relationship evidence fails validation %#', change => {
  render(<StudyStudio {...props} initial={{ ...processDiagram([melting, evaporation]), ...change }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/relationship evidence/i);
  expect(screen.queryByRole('img')).toBeNull();
});

function venn(first = 'North: {Oak, Ash, Elm}', second = 'South: {Elm, Oak, Pine}') {
  return { ...saved, title: 'Venn: North and South', kind: 'venn' as const, body: `${first}\n\n${second}`,
    sources: [{ ...source, quote: first }, { ...source, quote: second, page_index: 2 }] };
}

it('previews and reopens a Venn diagram with region members and both page citations', async () => {
  const item = venn();
  const request = vi.fn().mockResolvedValueOnce(json({ ...item, job: { status: 'completed', attempt: 1 } }))
    .mockResolvedValueOnce(json(item)).mockResolvedValueOnce(json({ items: [item] }));
  vi.stubGlobal('fetch', request);
  const view = render(<StudyStudio {...props} initial="Create" />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'venn' } });
  expect(screen.queryByLabelText('Focus')).toBeNull();
  await click('Generate');
  const diagram = { name: 'Venn diagram: North only 1, both 2, South only 1' };
  expect(await screen.findByRole('img', diagram)).toBeVisible();
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ kind: 'venn', count: 2,
    document_ids: ['one'], source_versions: { one: 'v1' } });
  await click('Save to library');
  await screen.findByText('Duplicate');
  view.unmount();
  render(<StudyStudio {...props} />);
  await click(item.title);
  expect(screen.getByRole('img', diagram)).toBeVisible();
  expect(screen.getByText('Oak, Elm')).toBeVisible();
  expect(screen.getByText('Ash')).toBeVisible();
  expect(screen.getByText('Pine')).toBeVisible();
  expect(screen.getByText(item.sources[0].quote)).toBeVisible();
  await click('Open Notes.pdf, page 3');
  expect(props.onSource).toHaveBeenCalledWith(item.sources[1]);
});

it('requires at most two selected Venn sources without silently dropping any', () => {
  const selected = ['one', 'two', 'three'].map(id => ({ ...files[0], name: id, id }));
  render(<StudyStudio {...props} files={selected} selected={selected} initial="Create" />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'venn' } });
  expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('three'));
  expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled();
});

it('distinguishes citations from the same page and keeps member markup inert', async () => {
  const item = venn('North: {<img src=x>, Oak}');
  item.sources[1].page_index = 1;
  render(<StudyStudio {...props} initial={item} />);
  expect(screen.getByText('<img src=x>')).toBeVisible();
  expect(document.querySelector('img')).toBeNull();
  await click('Open Notes.pdf, page 2, reference 2');
  expect(props.onSource).toHaveBeenCalledWith(item.sources[1]);
});

it.each([
  ['North: {A}', 'South: {a}', 'North only 1, both 0, South only 1'],
  ['North: {A}', 'South: {A}', 'North only 0, both 1, South only 0'],
  ['North: {A, B}', 'South: {A}', 'North only 1, both 1, South only 0'],
])('shows empty Venn regions for %s and %s', (a, b, counts) => {
  render(<StudyStudio {...props} initial={venn(a, b)} />);
  expect(screen.getByRole('img', { name: `Venn diagram: ${counts}` })).toBeVisible();
  expect(screen.getAllByText('None')[0]).toBeVisible();
});

it.each([{ sources: [] }, { body: 'Conflicting text' }, { sources: venn().sources.reverse() },
  venn('North: {Oak, Oak}'), venn('South: {Oak}'), venn('North: {}'), venn('North: {Oak, }'),
  venn('North: {Oak,Ash}'), venn('North: {Oak'), venn(`North: {${'a'.repeat(61)}}`),
  venn('North: {O\u2028ak}'), venn('North: {\u200b}'), venn('North: {A\u202eB}'),
  venn(`North: {${Array.from({ length: 21 }, (_, i) => i).join(', ')}}`),
])('withholds a diagram for missing or inconsistent set evidence %#', change => {
  render(<StudyStudio {...props} initial={{ ...venn(), ...change }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/set evidence/i);
  expect(screen.queryByRole('img')).toBeNull();
});

it('creates a cited table, saves it, and keeps exact values accessible across chart modes', async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ ...table, job: { status: 'completed', attempt: 1 } }))
    .mockResolvedValueOnce(json(table));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial="Create" />);
  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'table' } });
  fireEvent.change(screen.getByLabelText('Rows'), { target: { value: '2' } });
  await click('Generate');
  await click('Save to library');
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ kind: 'table', count: 2, document_ids: ['one'] });
  expect(await screen.findByRole('table', { name: 'Mass change' })).toBeVisible();
  expect(screen.getByRole('rowheader', { name: /Willow/ })).toBeVisible();
  expect(screen.getByRole('img', { name: /Bar chart.*Willow: -3.20 g.*Oak: 0 g/ })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'Pie' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Chart'), { target: { value: 'Line' } });
  expect(screen.getByRole('img', { name: /Line chart/ })).toBeVisible();
  expect(screen.getByRole('cell', { name: '-3.20 g' })).toBeVisible();
  await click('Open Notes.pdf, page 2');
  expect(props.onSource).toHaveBeenCalledWith(table.sources[0]);
});

it('shows a pie only for positive totals without negative values', () => {
  const body = 'Willow: 3.20 g\n\nOak: 1 g';
  const rows = table.data.rows.map((r, i) => ({ ...r, value: i ? '1' : '3.20' }));
  render(<StudyStudio {...props} initial={{ ...table, body, data: { rows }, sources: [{ ...source, quote: body }] }} />);
  fireEvent.change(screen.getByLabelText('Chart'), { target: { value: 'Pie' } });
  expect(screen.getByRole('img', { name: /Pie chart/ })).toBeVisible();
  expect(screen.getByText('76.2%')).toBeVisible();
});

it.each([{ sources: [] }, { body: 'Changed' }, { sources: [{ ...source, quote: 'Willow: -3.20 kg\nOak: 0 g' }] },
  { sources: [{ ...source, quote: 'Oak: 0 g\nWillow: -3.20 g' }] },
  { data: { rows: table.data.rows.map(row => ({ ...row, value: 'NaN' })) } }])('withholds invalid saved charts', change => {
  render(<StudyStudio {...props} initial={{ ...table, ...change }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/could not verify/i);
  expect(screen.queryByText('Create math quiz')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});

it('converts claims to editable text with versioned reference numbers and no model metadata', () => {
  const draft = draftFromChat({ id: 'm', sender: 'ai', timestamp: 1, text: '',
    blocks: [{ type: 'text', value: 'Willow', citation_ids: ['E2'] }],
    sources: [{ ...source, evidence_id: 'E2' }] });
  expect(draft).toMatchObject({ kind: 'note', body: 'Willow [1]', sources: [source] });
  expect(draft.sources[0]).not.toHaveProperty('evidence_id');
});

it('keeps a conflicting edit and submits only the draft with its original revision', async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ items: [saved] }))
    .mockResolvedValueOnce(json({ detail: 'Item changed' }, 409));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('My note');
  await click('Edit');
  fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'New text' } });
  await click('Save');
  expect(await screen.findByRole('alert')).toHaveTextContent('Item changed');
  expect(screen.getByLabelText('Text')).toHaveValue('New text');
  expect(request.mock.calls[1][1]).toMatchObject({ method: 'PUT', headers: { Authorization: 'Bearer test-session' } });
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ ...note, revision: 1, body: 'New text' });
});

it('creates a distinct text source from a saved note after confirmation', async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ items: [saved] })).mockResolvedValueOnce(json({
    documents: [{ filename: 'My note - revision 1.txt', document_id: 'copy', status: 'success' }],
  }));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
  const added = vi.fn();
  render(<StudyStudio {...props} onAdded={added} />);
  await click('My note');
  await click('Add as source');
  expect(request).toHaveBeenCalledTimes(1);
  await click('Add as source');
  await waitFor(() => expect(added).toHaveBeenCalledWith([expect.objectContaining({ id: 'copy', type: 'TXT' })]));
  const file = request.mock.calls[1][1].body.get('files');
  expect(await file.text()).toBe(saved.body);
});

it('generates from explicit selection, previews before saving and reopens cited evidence', async () => {
  const guide = { ...note, kind: 'guide', body: 'Plants\nWillow', data: { sections: [{ heading: 'Plants', text: 'Willow', sourceIndexes: [0] }] } };
  const request = vi.fn().mockResolvedValueOnce(json({ items: [] }))
    .mockImplementationOnce(async () => json({ ...saved, id: 'server-id', kind: 'guide',
      job: { status: 'running', attempt: 1 } }, 202))
    .mockImplementationOnce(async (url: string) => json({ ...saved, ...guide, id: url.split('/').pop(),
      revision: 2, job: { status: 'completed', attempt: 1 } }))
    .mockResolvedValueOnce(json({ ...saved, ...guide, revision: 3 }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} files={[...files, { ...files[0], id: 'two', name: 'Other.pdf' }]} />);
  await click('Create');
  expect(screen.getByLabelText('Other.pdf')).not.toBeChecked();
  await click('Generate');
  await screen.findByText('Plants');
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[1][0]).toMatch(/\/studio\/jobs\/[a-f0-9-]{36}$/);
  expect(request.mock.calls[2][0]).toMatch(/\/studio\/jobs\/server-id$/);
  expect(request.mock.calls[2][1].method).toBe('GET');
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({
    kind: 'guide', document_ids: ['one'], source_versions: { one: 'v1' },
  });
  await click('Save to library');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  expect(request.mock.calls[3][0]).toBe(`${request.mock.calls[2][0]}/save?revision=2`);
  expect(request.mock.calls[3][1].body).toBeUndefined();
  await screen.findByText(/Revision 3/);
  await click('Open Notes.pdf, page 2');
  expect(props.onSource).toHaveBeenCalledWith(source);
});

it('reuses the submission ID after a lost response without repeating a changed request', async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ items: [] })).mockRejectedValue(new TypeError('Disconnected'));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('Create');
  await click('Generate');
  await screen.findByText(/Check Library before retrying/);
  await click('Generate');
  await screen.findByText(/Check Library before retrying/);
  expect(request.mock.calls[2][0]).toBe(request.mock.calls[1][0]);
  fireEvent.change(screen.getByLabelText('Focus'), { target: { value: 'A different topic' } });
  await click('Generate');
  await screen.findByText(/Check Library before retrying/);
  expect(request.mock.calls[3][0]).not.toBe(request.mock.calls[1][0]);
});

it('tracks a newer running revision when another tab retries before the next status read', async () => {
  const first = { ...saved, kind: 'guide', job: { status: 'running', attempt: 1 } };
  const latest = { ...first, revision: 3, job: { status: 'running', attempt: 2 } };
  const request = vi.fn().mockResolvedValueOnce(json({ items: [first] })).mockResolvedValueOnce(json(latest))
    .mockResolvedValueOnce(json({ ...latest, revision: 4, job: { status: 'cancelled', attempt: 2 } }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('My note');
  await screen.findByText(/Attempt 2 of 3/);
  await click('Cancel generation');
  await screen.findByText(/Generation cancelled/);
  expect(request.mock.calls[2][0]).toMatch(/cancel\?revision=3$/);
});

it('recovers a running job after reload, cancels and retries without creating another draft', async () => {
  const running = { ...saved, kind: 'guide', body: '', job: { status: 'running', attempt: 1 } };
  const cancelled = { ...running, revision: 2, job: { status: 'cancelled', attempt: 1 } };
  const request = vi.fn().mockResolvedValueOnce(json({ items: [running] }))
    .mockResolvedValueOnce(json(running))
    .mockResolvedValueOnce(json(cancelled))
    .mockResolvedValueOnce(json({ items: [cancelled] }))
    .mockResolvedValueOnce(json({ ...running, revision: 3, job: { status: 'running', attempt: 2 } }))
    .mockResolvedValueOnce(json({ ...running, revision: 4, job: { status: 'failed', attempt: 2, error: 'Try fewer items.' } }));
  vi.stubGlobal('fetch', request);
  const view = render(<StudyStudio {...props} />);
  await screen.findByText(/Generating/);
  await click('My note');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  await click('Cancel generation');
  await screen.findByText(/Generation cancelled/);
  expect(request.mock.calls[2][0]).toMatch(/\/studio\/jobs\/a\/cancel\?revision=1$/);
  view.unmount();
  render(<StudyStudio {...props} />);
  await click('My note');
  await click('Retry generation');
  await screen.findByText('Try fewer items.');
  expect(request.mock.calls[4][0]).toMatch(/\/studio\/jobs\/a\/retry\?revision=2$/);
  expect(screen.queryByText('Share text')).toBeNull();
  expect(screen.queryByText('Save to library')).toBeNull();
});

it('falls back to the shared body when section data differs and prints only title and text', async () => {
  const guide = { ...saved, kind: 'guide', body: '<script>Text</script>', data: { sections: [{ heading: 'Old', text: 'Hidden' }] } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [guide] })));
  const print = vi.fn(() => {
    const output = document.querySelector('.studio-print')!;
    expect(output.textContent).toBe('My note\n\n<script>Text</script>');
    expect(output.querySelector('script')).toBeNull();
  });
  vi.stubGlobal('print', print);
  render(<StudyStudio {...props} />);
  await click('My note');
  expect(screen.queryByText('Hidden')).toBeNull();
  await click('Print or save PDF');
  expect(print).toHaveBeenCalledOnce();
  expect(document.querySelector('.studio-print')).toBeNull();
});

it.each(['note', 'venn', 'scientific'])('sends a shared code in the request body and renders only read-only text for %s', async kind => {
  const request = vi.fn().mockResolvedValueOnce(json({ items: [] })).mockResolvedValueOnce(json({
    kind, title: 'From class', body: '<script>Line</script>',
  }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('Open shared');
  fireEvent.change(screen.getByLabelText('Access code'), { target: { value: 'x'.repeat(43) } });
  await click('Read');
  expect(await screen.findByText('<script>Line</script>')).toBeVisible();
  expect(request.mock.calls[1][0]).toMatch(/\/api\/library\/shared$/);
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ token: 'x'.repeat(43) });
  expect(screen.queryByText('Edit')).toBeNull();
});

it('records one missed attempt and can practice it again from progress', async () => {
  const question = { question: 'Willow?', type: 'true-false', correctAnswer: 'True', difficulty: 'easy',
    explanation: 'Look at page 2.', sourceIndexes: [0] };
  const quiz = { ...saved, kind: 'quiz', data: { questions: [question] } };
  const items: unknown[] = [quiz];
  const request = vi.fn(async (_: string, init: RequestInit) => {
    if (init.method === 'GET') return json({ items });
    const attempt = { ...saved, ...JSON.parse(String(init.body)), id: 'b' };
    items.push(attempt);
    return json(attempt);
  });
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('My note');
  await click('Start quiz');
  expect(screen.queryByText('Willow')).toBeNull();
  await click('False');
  expect(screen.getByText('Willow')).toBeVisible();
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
  await click('Open Notes.pdf, page 2');
  expect(props.onSource).not.toHaveBeenCalled();
  await click('Open Notes.pdf, page 2');
  expect(props.onSource).toHaveBeenCalledWith(source);
  await click('Finish Quiz');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(request.mock.calls[1][1].body))).toMatchObject({
    kind: 'attempt', sources: [source], data: { score: 0, total: 1, missed: [question] },
  });
  await click('Close quiz');
  await click('Progress');
  await click('Practice missed (1)');
  expect(await screen.findByText('Willow?')).toBeVisible();
});

it('shows exactly the text to be shared and removes the code when revoked', async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ items: [saved] }))
    .mockResolvedValueOnce(json({ token: 'x'.repeat(43) }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('My note');
  fireEvent.click(screen.getByText('Share text'));
  expect(screen.getByLabelText('Sharing preview')).toHaveTextContent('My note Compare sites');
  expect(screen.getByLabelText('Sharing preview')).not.toHaveTextContent('Willow');
  await click('Create code');
  expect(await screen.findByLabelText('Access code')).toHaveValue('x'.repeat(43));
  await click('Revoke access');
  await waitFor(() => expect(screen.queryByLabelText('Access code')).toBeNull());
  expect(request.mock.calls[2][0]).toMatch(/\/library\/a\/share\?revision=1$/);
});

it('keeps undated tasks available in Planner after scheduled tasks', async () => {
  const task = { ...saved, kind: 'task', title: 'Choose date' };
  const scheduled = { ...task, title: 'Read notes', id: 'b', data: { due: '2050-01-01' } };
  vi.stubGlobal('fetch', vi.fn(async () => json({ items: [task, scheduled, saved] })));
  render(<StudyStudio {...props} initial="Planner" />);
  const tasks = await screen.findAllByRole('checkbox');
  expect(tasks.map(input => input.getAttribute('aria-label'))).toEqual(['Complete Read notes', 'Complete Choose date']);
  expect(screen.queryByText('My note')).toBeNull();
});

it('persists a card rating with a new due date and the correct deck revision', async () => {
  const deck = { ...saved, kind: 'cards', data: { cards: [{ front: 'Tree?', back: 'Alder', sourceIndexes: [0] }] } };
  const request = vi.fn().mockResolvedValueOnce(json({ items: [deck] }))
    .mockImplementation(async (_, init) => json({ ...deck, ...JSON.parse(init.body), revision: 2 }));
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} />);
  await click('My note');
  await click('Show answer');
  expect(screen.getByText('Alder')).toBeVisible();
  await click('Good');
  expect(await screen.findByText(/All caught up/)).toBeVisible();
  const update = JSON.parse(request.mock.calls[1][1].body);
  expect(update.revision).toBe(1);
  expect(update.data.cards[0]).toMatchObject({ repetitions: 1, interval: 1, sourceIndexes: [0] });
  expect(Date.parse(update.data.cards[0].nextReviewDate)).toBeGreaterThan(Date.now());
});

it('resumes a timed test and commits the score once without disclosing answers before submission', async () => {
  const question = { question: 'Willow?', type: 'true-false', correctAnswer: 'True', difficulty: 'easy',
    explanation: 'Look at page 2.', sourceIndexes: [0] };
  const quiz = { ...saved, kind: 'quiz', data: { questions: [question] } };
  let exam: any;
  const request = vi.fn(async (_: string, init: RequestInit) => {
    if (init.method === 'GET') return json({ items: exam ? [exam, quiz] : [quiz] });
    const payload = JSON.parse(String(init.body));
    exam = { ...saved, ...payload, id: 'b', revision: (payload.revision ?? 0) + 1 };
    return json(exam);
  });
  vi.stubGlobal('fetch', request);
  const view = render(<StudyStudio {...props} />);
  await click('My note');
  await click('Start timed test');
  await screen.findByText('Willow?');
  const deadline = exam.data.deadline;
  expect(deadline).toBeGreaterThan(Date.now());
  fireEvent.click(screen.getByLabelText('False'));
  expect(screen.queryByText(question.explanation)).toBeNull();
  await click('Save and close');
  await screen.findByRole('button', { name: 'Resume test' });
  view.unmount();
  render(<StudyStudio {...props} />);
  await click('Timed test: My note');
  await click('Resume test');
  expect(screen.getByLabelText('False')).toBeChecked();
  expect(exam.data.deadline).toBe(deadline);
  await click('Submit test');
  expect(await screen.findByText(/0\/1 correct/)).toBeVisible();
  expect(exam.kind).toBe('attempt');
  expect(exam.data.missed[0].question).toBe('Willow?');
  expect(exam.revision).toBe(3);
});

const blank = { question: 'Mass: ___ g', type: 'fill-in-the-blank', correctAnswer: '3.20',
  explanation: 'Read the correction.', difficulty: 'easy', sourceIndexes: [0] };

it('rejects broken blank prompts, keys and stored answers', () => {
  for (const change of [{ question: '___ and ___' }, { question: '____ g' }, { question: '___' },
    { question: 'No gap' }, { correctAnswer: ['A'] }, { correctAnswer: 'x'.repeat(121) },
    { correctAnswer: 'a\nb' }, { correctAnswer: '  ' }, { correctAnswer: '___' }, { options: ['3.20'] }]) {
    expect(quizData.safeParse({ questions: [{ ...blank, ...change }] }).success).toBe(false);
  }
  expect(examData.safeParse({ questions: [blank], answers: ['x'.repeat(121)], started: 1, deadline: 2 }).success).toBe(false);
});

it('resumes timed blanks, records incorrect and unknown responses, and retries without prefilling', async () => {
  const questions = [blank, { ...blank, question: 'Second ___' }, { ...blank, question: 'Third ___' }];
  let item = { ...saved, kind: 'exam', data: { started: Date.now(), deadline: Date.now() + 60000,
    questions, answers: ['', '', ''] } };
  vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => {
    if (init.method === 'GET') return json({ items: [item] });
    item = { ...item, ...JSON.parse(String(init.body)) };
    return json(item);
  }));
  const view = render(<StudyStudio {...props} />);
  await click('My note');
  await click('Resume test');
  const field = () => screen.getByLabelText('Fill in the blank: Mass: blank g');
  fireEvent.change(field(), { target: { value: '2.50' } });
  expect(screen.queryByText(blank.explanation)).toBeNull();
  await click('Save and close');
  await screen.findByText('Resume test');
  view.unmount();
  render(<StudyStudio {...props} />);
  await click('My note');
  await click('Resume test');
  expect(field()).toHaveValue('2.50');
  fireEvent.change(screen.getByLabelText('Fill in the blank: Third blank'), { target: { value: '3.20' } });
  await click('Submit test');
  expect(await screen.findByText(/1\/3 correct/)).toHaveTextContent('Your answer: 2.50');
  expect(attemptData.parse(item.data)).toMatchObject({ score: 1, unknown: 1,
    missed: [{ ...blank, response: '2.50' }, { response: '' }] });
  await click('Progress');
  await click('Practice missed (2)');
  expect(field()).toHaveValue('');
});

const multi = { question: 'Select inputs', type: 'multi-select', difficulty: 'easy',
  options: ['Water', 'Sunlight', 'Stone'], correctAnswer: ['Sunlight', 'Water'], explanation: 'Both.', sourceIndexes: [0] };

it('rejects malformed stored multi-select questions and forged exam choices', () => {
  for (const correctAnswer of ['Water', ['Water'], ['Water', 'Water'], ['Water', 'Ice'], multi.options]) {
    expect(quizData.safeParse({ questions: [{ ...multi, correctAnswer }] }).success).toBe(false);
  }
  for (const answer of ['Water', ['Water', 'Water'], ['Ice']]) {
    expect(examData.safeParse({ questions: [multi], answers: [answer], started: 1, deadline: 2 }).success).toBe(false);
  }
});

it('resumes multi-select answers and records extra choices, blanks and exact sets separately', async () => {
  const questions = [multi, { ...multi, question: 'Extra?' }, { ...multi, question: 'Skipped?' }];
  let latest = { ...saved, kind: 'quiz', data: { questions } };
  vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => {
    if (init.method === 'GET') return json({ items: [latest] });
    latest = { ...latest, ...JSON.parse(String(init.body)) };
    return json(latest);
  }));
  const view = render(<StudyStudio {...props} />);
  await click('My note');
  await click('Start timed test');
  await screen.findByText('Select inputs');
  for (const value of ['Water', 'Sunlight', 'Stone']) {
    const inputs = screen.getAllByLabelText(value);
    if (value !== 'Stone') fireEvent.click(inputs[0]);
    fireEvent.click(inputs[1]);
  }
  expect(screen.queryByText('Both.')).toBeNull();
  await click('Save and close');
  await screen.findByText('Resume test');
  view.unmount();
  render(<StudyStudio {...props} />);
  await click('Timed test: My note');
  await click('Resume test');
  expect(screen.getAllByLabelText('Water')[0]).toBeChecked();
  await click('Submit test');
  expect(await screen.findByText(/1\/3 correct/)).toBeVisible();
  expect(latest.data).toMatchObject({ score: 1, unknown: 1, correct: [multi.question], missed: questions.slice(1) });
  expect(latest.data).toMatchObject({ missed: [{ selected: multi.options }, { selected: [] }] });
  expect(attemptData.parse(latest.data).missed[0]).toMatchObject({ selected: multi.options });
  expect(attemptData.safeParse({ ...latest.data, missed: [{ ...multi, selected: ['Ice'] }, multi] }).success).toBe(false);
  expect(screen.getByText(/Selected: Stone/)).toHaveTextContent('Selected: None');
  await click('Progress');
  await click('Practice missed (2)');
  expect(screen.getByText('Extra?')).toBeVisible();
  expect(screen.getByLabelText('Stone')).not.toBeChecked();
});

it('locks an expired timed test without letting a learner change the recorded answers', async () => {
  const exam = { ...saved, kind: 'exam', data: { started: Date.now() - 65000, deadline: Date.now() - 5000,
    answers: [''], questions: [{ question: 'Willow?', type: 'true-false', correctAnswer: 'True',
      difficulty: 'easy', explanation: 'Review the table.' }] } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [exam] })));
  render(<StudyStudio {...props} />);
  await click('My note');
  await click('Resume test');
  expect(screen.getByText(/Time is up/)).toBeVisible();
  expect(screen.getByLabelText('False')).toBeDisabled();
  expect(screen.queryByText('Review the table.')).toBeNull();
});

it('opens a saved item directly from a palette result without reloading the library', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(<StudyStudio {...props} initial={saved} />);
  expect(screen.getByRole('heading', { name: 'My note' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Download text' })).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it('recommends unresolved questions only within the same source version and counts actual practice days', async () => {
  const q = { question: 'Mass?', type: 'short-answer', difficulty: 'mixed', correctAnswer: '3.20 g', explanation: 'Use the correction.' };
  const failed = { ...saved, kind: 'attempt', data: { total: 1, score: 0, seconds: 10, missed: [q] } };
  const retried = { ...failed, id: 'b', data: { total: 1, score: 1, seconds: 15, missed: [], correct: [q.question] } };
  const old = { ...failed, id: 'c', sources: [{ ...source, source_version: 'v0' }] };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [retried, failed, old] })));
  render(<StudyStudio {...props} initial="Progress" />);
  expect(await screen.findByText(/1\/3 correct across 3 attempts/)).toBeVisible();
  expect(screen.getByText(/1 day of quiz practice/)).toBeVisible();
  expect(screen.getAllByText('Needs review: Mass?')).toHaveLength(1);
  expect(screen.getByText(/Source version unavailable/)).toBeVisible();
});

it('counts consecutive local practice days through yesterday, ignoring duplicates and older gaps', () => {
  const attempts = [7, 7, 8, 9, 5].map(day => ({
    ...saved, kind: 'attempt' as const, data: { total: 1, score: 1, seconds: 10, missed: [] },
    updated_at: new Date(2026, 2, day, 23, 50).toISOString(),
  }));
  expect(practiceHistory(attempts, new Date(2026, 2, 10))).toMatchObject({ streak: 3, days: 4 });
  expect(practiceHistory(attempts, new Date(2026, 2, 11)).streak).toBe(0);
});

it('shows saved attempts and tasks together on a local calendar and opens the original task', async () => {
  const today = new Date();
  const due = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const task = { ...saved, kind: 'task', data: { due }, title: 'Review the correction' };
  const attempt = { ...saved, id: 'b', kind: 'attempt', data: { total: 1, score: 1, seconds: 10, missed: [] } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [task, attempt] })));
  render(<StudyStudio {...props} initial="Progress" />);
  expect(await screen.findByText(/1 day in a row/)).toBeVisible();
  await click('Next month');
  expect(screen.queryByText('Review the correction')).toBeNull();
  await click('Previous month');
  await click('Review the correction');
  expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
});

it('limits an adaptive follow-up to the missed question’s current sources', async () => {
  const second = { ...source, document_id: 'two', title: 'Second.txt', source_version: 'v2' };
  const q = { question: 'Mass?', type: 'short-answer', difficulty: 'easy', correctAnswer: '3.20 g',
    explanation: 'Use the correction.', sourceIndexes: [1] };
  const failed = { ...saved, kind: 'attempt', sources: [source, second],
    data: { total: 1, score: 0, seconds: 10, missed: [q] } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [failed] })));
  const ready = [...files, { ...files[0], id: 'two', name: 'Second.txt', sourceVersion: 'v2' },
    { ...files[0], id: 'b', name: 'Other.txt' }];
  render(<StudyStudio {...props} initial="Progress" files={ready} selected={ready} />);
  await click('Create follow-up quiz');
  expect(screen.getByLabelText('Format')).toHaveValue('quiz');
  expect(screen.getByLabelText('Focus')).toHaveValue('New questions about: Mass?');
  expect(screen.getByLabelText('Other.txt')).not.toBeChecked();
  expect(screen.getByLabelText('Notes.pdf')).not.toBeChecked();
  expect(screen.getByLabelText('Second.txt')).toBeChecked();
});

it('groups unresolved misses into at most two current review topics', () => {
  const book = { ...source, page_index: 1 };
  const second = { ...source, document_id: 'two', title: 'Second.txt', source_version: 'v2', page_index: 2 };
  const old = { ...source, document_id: 'old', title: 'Old.pdf', source_version: 'v0' };
  const q = (question: string, sourceIndexes?: number[]) => ({ question, type: 'true-false' as const,
    correctAnswer: 'True', difficulty: 'easy' as const, explanation: '', sourceIndexes });
  const attempt = { ...saved, id: 't', kind: 'attempt' as const, title: 'Quiz', sources: [book, second, old],
    data: { total: 6, score: 0, seconds: 10, missed: [
      q('Q1', [0]), q('Q2', [1]), q('Q3', [1]), q('Q1', [0]), q('Stale', [2]), q('Bad', []),
    ] } };
  const ready = [...files, { ...files[0], id: 'two', name: 'Second.txt', sourceVersion: 'v2' }];
  expect(reviewTopics(practiceHistory([attempt]).attempts, ready)).toEqual([
    { key: '["two","v2",3]', source: second, page: 3, count: 2, questions: ['Q2', 'Q3'] },
    { key: '["one","v1",2]', source: book, page: 2, count: 1, questions: ['Q1'] },
  ]);
});

it('shows two review topics with page links and focused follow-up quizzes', async () => {
  const second = { ...source, document_id: 'two', source_version: 'v2', title: 'Second.txt', page_index: 2 };
  const q = (question: string, sourceIndexes: number[]) => ({ question, type: 'true-false' as const,
    correctAnswer: 'True', difficulty: 'easy' as const, explanation: '', sourceIndexes });
  const failed = { ...saved, kind: 'attempt', title: 'Field quiz', sources: [source, second],
    data: { total: 3, score: 0, seconds: 12, missed: [q('A?', [0]), q('B?', [1]), q('C?', [1])] } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [failed] })));
  const ready = [...files, { ...files[0], id: 'two', name: 'Second.txt', sourceVersion: 'v2' }];
  render(<StudyStudio {...props} initial="Progress" files={ready} selected={ready} />);
  const review = await screen.findByRole('region', { name: 'Practice focus' });
  expect(within(review).getByText(/Second\.txt · p\. 3/)).toBeVisible();
  expect(within(review).getByText(/2 unresolved questions/)).toBeVisible();
  expect(within(review).getByText(/Notes\.pdf · p\. 2/)).toBeVisible();
  fireEvent.click(within(review).getByRole('button', { name: 'Review Notes.pdf · p. 2' }));
  expect(props.onClose).toHaveBeenCalledOnce();
  expect(props.onSource).toHaveBeenCalledWith(source);
  fireEvent.click(within(review).getByRole('button', { name: 'Follow-up quiz for Second.txt · p. 3' }));
  expect(screen.getByLabelText('Format')).toHaveValue('quiz');
  expect(screen.getByLabelText('Focus')).toHaveValue('New questions about: B? C?');
  expect(screen.getByLabelText('Second.txt')).toBeChecked();
  expect(screen.getByLabelText('Notes.pdf')).not.toBeChecked();
});

it('bounds grounded tutor prompts and includes only stored answer details', () => {
  expect(mistakePrompt({ question: 'Mass?', correctAnswer: '3.20 g', explanation: 'Use the correction.' }, 'Reading'))
    .toContain('Help me understand a quiz question I missed from "Reading".\nQuestion: Mass?\nSaved answer: 3.20 g');
  const multi = mistakePrompt({ question: 'Mass?', correctAnswer: ['A', 'B'], explanation: '', selected: [] }, '');
  expect(multi).toContain('My answer: (none)');
  expect(multi).toContain('Saved answer: A; B');
  const long = mistakePrompt({
    question: '🧪'.repeat(900), correctAnswer: '✅'.repeat(400), explanation: 'Explanation '.repeat(200),
    selected: ['Choice '.repeat(100)],
  }, 'Title '.repeat(200));
  expect(long.length).toBeLessThanOrEqual(2000);
  expect(long).toContain('Saved answer:');
  expect(long).toContain('using only my selected sources');
});

it('resolves only current source versions needed by a missed question', () => {
  const [first] = files;
  const second = { ...first, id: 'two', name: 'Second.txt', sourceVersion: 'v2' };
  const refs = [
    { document_id: 'one', source_version: 'v1', title: 'Notes.pdf' },
    { document_id: 'two', source_version: 'v2', title: 'Second.txt' },
    { document_id: 'two', source_version: 'v2', title: 'Duplicate' },
  ];
  expect(questionSources({ sourceIndexes: [1] }, refs, [first, second])).toEqual([refs[1]]);
  expect(questionSources({}, refs, [first, second])).toEqual(refs.slice(0, 2));
  expect(questionSources({ sourceIndexes: [1, 2] }, refs, [first, second])).toEqual([refs[1]]);
  expect(questionSources({ sourceIndexes: [] }, refs, [first, second])).toBeNull();
  expect(questionSources({ sourceIndexes: [3] }, refs, [first, second])).toBeNull();
  expect(questionSources({ sourceIndexes: [0] }, refs, [first, second])).toEqual([refs[0]]);
  expect(questionSources({ sourceIndexes: [1] }, refs, [first, { ...second, sourceVersion: 'v3' }])).toBeNull();
  expect(questionSources({ sourceIndexes: [1] }, refs, [])).toBeNull();
});

it('hands one unresolved missed question to the tutor only when its cited source version is available', async () => {
  const onAskTutor = vi.fn();
  const second = { ...files[0], id: 'two', name: 'Second.txt', sourceVersion: 'v2' };
  const stale = { ...source, document_id: 'stale', source_version: 'v2', title: 'Old.pdf' };
  const current = { ...source, document_id: 'two', source_version: 'v2', title: 'Second.txt' };
  const missed = [
    { question: 'Mass: ___ g', type: 'fill-in-the-blank', difficulty: 'easy', correctAnswer: '3.20',
      explanation: 'Use the correction.', sourceIndexes: [1], response: '2.5' },
    { question: 'Why old?', type: 'short-answer', difficulty: 'easy', correctAnswer: 'Old',
      explanation: 'From the old version.', sourceIndexes: [0] },
  ];
  const failed = { ...saved, kind: 'attempt', title: 'Mass quiz', sources: [stale, current],
    data: { total: 2, score: 0, seconds: 12, missed } };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [failed] })));
  render(<StudyStudio {...props} initial="Progress" files={[files[0], second]} selected={[files[0], second]}
    onAskTutor={onAskTutor} />);
  const explain = await screen.findByRole('button', { name: 'Explain with tutor: Mass: ___ g' });
  expect(screen.queryByRole('button', { name: 'Explain with tutor: Why old?' })).toBeNull();
  fireEvent.click(explain);
  expect(onAskTutor).toHaveBeenCalledOnce();
  const [prompt, sources] = onAskTutor.mock.calls[0];
  expect(sources).toEqual([current]);
  expect(prompt).toContain('Mass quiz');
  expect(prompt).toContain('Question: Mass: ___ g');
  expect(prompt).toContain('My answer: 2.5');
  expect(prompt).toContain('Saved answer: 3.20');
  expect(prompt).toContain('Saved explanation: Use the correction.');
  expect(prompt.length).toBeLessThanOrEqual(2000);
  expect(screen.getByText('Source version unavailable. You can still read this result in Library.')).toBeVisible();
});
