import { useEffect, useId, useState } from 'react';
import { z } from 'zod';
import { saveItem, type Draft, type Item, type Source } from '../services/library';
import { References } from './StudioDocument';
import WorkspaceDialog from './WorkspaceDialog';

const limit = 8000;
const text = z.string().refine(value => !!value.trim());
export const codeLanguages = ['Python', 'JavaScript', 'Java', 'C++'] as const;
const prompt = z.object({
  question: text, sample: text,
  rubric: z.array(text).min(2).max(5).refine(rules =>
    new Set(rules.map(rule => rule.trim().toLowerCase().replace(/\s+/g, ' '))).size === rules.length),
  sourceIndexes: z.array(z.number().int().nonnegative()).min(1),
});
const codingPrompt = prompt.extend({
  language: z.enum(codeLanguages), exampleInput: text, expectedOutput: text,
}).refine(task => task.rubric.length >= 3);
const writtenData = z.object({
  essay: prompt.optional(),
  coding: codingPrompt.optional(),
  started: z.number().int().optional(),
  deadline: z.number().int().optional(),
  response: z.string().max(limit).optional(),
  marks: z.array(z.number().int().nonnegative()).max(5).optional(),
});

export function writtenLabel(item?: Draft) {
  return item?.data?.coding ? 'Coding' : item?.data?.essay ? 'Essay' : undefined;
}

export function readWritten(item: Item) {
  const data = writtenData.safeParse(item.data).data;
  if (!data || (data.essay && data.coding)) return;
  const task = data.coding ?? data.essay;
  const { started, deadline, response, marks } = data;
  if (!task || !task.sourceIndexes.every(i => item.sources[i]?.quote?.trim()) ||
      new Set(task.sourceIndexes).size !== task.sourceIndexes.length) return;
  if (item.kind === 'quiz') return { ...data, task };
  if (item.kind !== 'exam' && item.kind !== 'attempt') return;
  if (started === undefined || response === undefined || (deadline !== undefined && deadline <= started)) return;
  if (marks && (item.kind !== 'attempt' || (!response.trim() && marks.length) || new Set(marks).size !== marks.length ||
      marks.some(i => i >= task.rubric.length))) return;
  return { ...data, task };
}

type Data = NonNullable<ReturnType<typeof readWritten>>;

export function writtenScore({ marks, task, response }: Data) {
  if (!response?.trim()) return `No response: 0/${task.rubric.length}`;
  return marks ? `Self-assessed: ${marks.length}/${task.rubric.length}` : 'Awaiting self-assessment';
}

function Example({ coding }: Pick<Data, 'coding'>) {
  if (!coding) return null;
  return <section>
    <h3>{coding.language} example</h3>
    <dl>
      <dt>Input</dt><dd><code className="whitespace-pre-wrap">{coding.exampleInput}</code></dd>
      <dt>Expected output</dt><dd><code className="whitespace-pre-wrap">{coding.expectedOutput}</code></dd>
    </dl>
  </section>;
}

export function WrittenDetail({ item, start, save, onSource }: {
  item: Item; start: (minutes?: number) => void; save: (draft: Draft) => void; onSource: (ref: Source) => void;
}) {
  const data = readWritten(item);
  if (!data) return <p role="alert">This task or its supporting evidence is incomplete.</p>;
  const { task, coding, marks, response } = data;
  if (item.kind === 'exam') return <button className="studio-primary" onClick={() => start()}>
    {coding ? 'Resume coding' : 'Resume essay'}
  </button>;
  return <>
    <h3 className="whitespace-pre-wrap">{task.question}</h3>
    <Example coding={coding} />
    <References sources={item.sources} indexes={task.sourceIndexes} onSource={onSource} />
    {item.kind === 'quiz' ? <>
      <p>Assess your own response after submission. Each criterion is worth one point.</p>
      {coding && <p>Code is saved as text and is not executed.</p>}
      <ul className="list-disc pl-5">{task.rubric.map(rule => <li key={rule}>{rule}</li>)}</ul>
      {!item.job && <form className="studio-row" onSubmit={event => {
        event.preventDefault();
        start(Number(new FormData(event.currentTarget).get('minutes')));
      }}>
        <button type="button" className="studio-primary" onClick={() => start()}>{coding ? 'Start coding' : 'Start essay'}</button>
        <label>Minutes<input type="number" min="1" max="180" required defaultValue="30" name="minutes" /></label>
        <button>{coding ? 'Start timed coding test' : 'Start timed essay'}</button>
      </form>}
    </> : <>
      <h3>Your submission</h3>
      <div className="whitespace-pre-wrap">{coding && response?.trim() ? <code>{response}</code> :
        response?.trim() ? response : 'No response submitted.'}</div>
      <h3>{coding ? 'Sample solution' : 'Sample response'}</h3>
      {coding && <p>Generated code may contain mistakes. Compare it with the excerpts and example before scoring.</p>}
      <div className="whitespace-pre-wrap">{coding ? <code>{task.sample}</code> : task.sample}</div>
      <form className="studio-pane" onSubmit={event => {
        event.preventDefault();
        const checked = new FormData(event.currentTarget).getAll('criterion').map(Number);
        save({ ...item, data: { ...item.data, marks: checked }, body: [item.body, writtenScore({ ...data, marks: checked }),
          ...task.rubric.map((rule, i) => `${checked.includes(i) ? 1 : 0}/1 · ${rule}`)].join('\n') });
      }}>
        <fieldset disabled={!!marks || !response?.trim()}>
          <legend>Self-assessment · one point per criterion met</legend>
          {task.rubric.map((rule, i) => <label key={rule} className="flex items-center gap-3 py-2">
            <input type="checkbox" name="criterion" value={i} defaultChecked={marks?.includes(i)} />{rule}
          </label>)}
        </fieldset>
        {marks || !response?.trim() ? <p role="status">{writtenScore(data)}</p> :
          <button className="studio-primary">Save self-assessment</button>}
      </form>
    </>}
  </>;
}

export function WrittenEditor({ exam, onSaved, onClose }: {
  exam: Item; onSaved: (item: Item) => void; onClose: () => void;
}) {
  const [data] = useState(() => readWritten(exam)!);
  const { task, coding, deadline } = data;
  const help = useId();
  const [response, setResponse] = useState(data.response ?? '');
  const [now, setNow] = useState(Date.now);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const seconds = deadline === undefined ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  const dirty = response !== data.response;
  useEffect(() => {
    if (!dirty) return;
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  async function finish(submit: boolean, separate = false) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const next: Draft = { ...exam, data: { ...exam.data, response } };
      if (submit) {
        next.kind = 'attempt';
        const example = coding ? `${coding.language}\nInput: ${coding.exampleInput}\nExpected output: ${coding.expectedOutput}\n` : '';
        next.body = `${task.question}\n${example}\nYour submission:\n${response.trim() ? response : 'No response'}\n\n${coding ? 'Sample solution' : 'Sample response'}:\n${task.sample}`;
      }
      onSaved(await saveItem(next, separate ? undefined : exam));
    } catch (reason) {
      setConflict(reason instanceof Error && 'status' in reason && reason.status === 409);
      setError(reason instanceof Error ? reason.message : 'Could not save. Keep this window open and try again.');
      setSaving(false);
    }
  }
  function leave() {
    if (!saving && (!dirty || window.confirm('Discard unsaved writing?'))) onClose();
  }
  return <WorkspaceDialog label={coding ? 'Coding exercise' : 'Essay'} onClose={leave}>
    <div className="workspace-dialog-panel study-form studio">
      <h2 className="whitespace-pre-wrap">{task.question}</h2>
      {seconds !== null && (seconds ? <p role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} remaining</p>
        : <p role="status">Time is up. Your response is locked.</p>)}
      <Example coding={coding} />
      {task.sourceIndexes.map(i => <blockquote key={i}>
        <strong>{exam.sources[i].title}{exam.sources[i].page_index != null && `, page ${exam.sources[i].page_index! + 1}`}</strong>
        <p className="whitespace-pre-wrap">{exam.sources[i].quote}</p>
      </blockquote>)}
      <h3>Rubric · one point each</h3>
      <ul className="list-disc pl-5">{task.rubric.map(rule => <li key={rule}>{rule}</li>)}</ul>
      {coding && <p id={help}>Code is saved as text and is not executed. Use spaces for indentation. Tab moves to the next control.</p>}
      <label>{coding ? `Your ${coding.language} code` : 'Your essay'}
        <textarea rows={9} value={response} maxLength={limit} disabled={saving || (seconds === 0 && !error)}
          readOnly={seconds === 0}
          {...(coding && { className: 'font-mono', spellCheck: false, autoCorrect: 'off', autoCapitalize: 'none',
            autoComplete: 'off', 'aria-describedby': help })}
        onChange={event => { if (!deadline || Date.now() < deadline) setResponse(event.target.value); }} /></label>
      <p>{response.length}/{limit} characters. Save before leaving. Submission locks your work for self-assessment.</p>
      {error && <p role="alert">{error}</p>}
      {conflict && <p>Another revision exists. Copy your work or submit a separate attempt to leave that revision unchanged.</p>}
      <div className="study-actions">
        <button disabled={saving} onClick={leave}>Close</button>
        {!conflict && <button disabled={saving} onClick={() => finish(false)}>Save and close</button>}
        <button className="studio-primary" disabled={saving || (!response.trim() && seconds !== 0)}
          onClick={() => finish(true, conflict)}>{conflict ? 'Submit as separate attempt' : coding ? 'Submit code' : 'Submit essay'}</button>
      </div>
    </div>
  </WorkspaceDialog>;
}
