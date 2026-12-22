import { useEffect, useState } from 'react';
import { z } from 'zod';
import { saveItem, type Draft, type Item, type Source } from '../services/library';
import { References } from './StudioDocument';
import WorkspaceDialog from './WorkspaceDialog';

const limit = 8000;
const text = z.string().refine(value => !!value.trim());
const essayData = z.object({
  essay: z.object({
    question: text, sample: text,
    rubric: z.array(text).min(2).max(5).refine(rules =>
      new Set(rules.map(rule => rule.trim().toLowerCase().replace(/\s+/g, ' '))).size === rules.length),
    sourceIndexes: z.array(z.number().int().nonnegative()).min(1),
  }),
  started: z.number().int().optional(),
  deadline: z.number().int().optional(),
  response: z.string().max(limit).optional(),
  marks: z.array(z.number().int().nonnegative()).max(5).optional(),
});

export function readEssay(item: Item) {
  const data = essayData.safeParse(item.data).data;
  if (!data) return;
  const { essay, started, deadline, response, marks } = data;
  if (!essay.sourceIndexes.every(i => item.sources[i]?.quote?.trim()) ||
      new Set(essay.sourceIndexes).size !== essay.sourceIndexes.length) return;
  if (item.kind === 'quiz') return data;
  if (item.kind !== 'exam' && item.kind !== 'attempt') return;
  if (started === undefined || response === undefined || (deadline !== undefined && deadline <= started)) return;
  if (marks && (item.kind !== 'attempt' || (!response.trim() && marks.length) || new Set(marks).size !== marks.length ||
      marks.some(i => i >= essay.rubric.length))) return;
  return data;
}

type Data = NonNullable<ReturnType<typeof readEssay>>;

export function essayScore({ marks, essay, response }: Data) {
  if (!response?.trim()) return `No response: 0/${essay.rubric.length}`;
  return marks ? `Self-assessed: ${marks.length}/${essay.rubric.length}` : 'Awaiting self-assessment';
}

export function EssayDetail({ item, start, save, onSource }: {
  item: Item; start: (minutes?: number) => void; save: (draft: Draft) => void; onSource: (ref: Source) => void;
}) {
  const data = readEssay(item);
  if (!data) return <p role="alert">This essay or its supporting evidence is incomplete.</p>;
  const { essay, marks, response } = data;
  if (item.kind === 'exam') return <button className="studio-primary" onClick={() => start()}>Resume essay</button>;
  return <>
    <h3>{essay.question}</h3>
    <References sources={item.sources} indexes={essay.sourceIndexes} onSource={onSource} />
    {item.kind === 'quiz' ? <>
      <p>Assess your own response after submission. Each criterion is worth one point.</p>
      <ul className="list-disc pl-5">{essay.rubric.map(rule => <li key={rule}>{rule}</li>)}</ul>
      {!item.job && <form className="studio-row" onSubmit={event => {
        event.preventDefault();
        start(Number(new FormData(event.currentTarget).get('minutes')));
      }}>
        <button type="button" className="studio-primary" onClick={() => start()}>Start essay</button>
        <label>Minutes<input type="number" min="1" max="180" required defaultValue="30" name="minutes" /></label>
        <button>Start timed essay</button>
      </form>}
    </> : <>
      <h3>Your submission</h3>
      <div className="whitespace-pre-wrap">{response || 'No response submitted.'}</div>
      <h3>Sample response</h3>
      <div className="whitespace-pre-wrap">{essay.sample}</div>
      <form className="studio-pane" onSubmit={event => {
        event.preventDefault();
        const checked = new FormData(event.currentTarget).getAll('criterion').map(Number);
        const next = { ...data, marks: checked };
        save({ ...item, data: next, body: [item.body, essayScore(next),
          ...essay.rubric.map((rule, i) => `${checked.includes(i) ? 1 : 0}/1 · ${rule}`)].join('\n') });
      }}>
        <fieldset disabled={!!marks || !response?.trim()}>
          <legend>Self-assessment · one point per criterion met</legend>
          {essay.rubric.map((rule, i) => <label key={rule} className="flex items-center gap-3 py-2">
            <input type="checkbox" name="criterion" value={i} defaultChecked={marks?.includes(i)} />{rule}
          </label>)}
        </fieldset>
        {marks || !response?.trim() ? <p role="status">{essayScore(data)}</p> :
          <button className="studio-primary">Save self-assessment</button>}
      </form>
    </>}
  </>;
}

export function EssayWriter({ exam, onSaved, onClose }: {
  exam: Item; onSaved: (item: Item) => void; onClose: () => void;
}) {
  const [data] = useState(() => readEssay(exam)!);
  const { essay, deadline } = data;
  const [response, setResponse] = useState(data.response ?? '');
  const [now, setNow] = useState(Date.now);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const seconds = deadline === undefined ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  async function finish(submit: boolean) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const next: Draft = { ...exam, data: { ...data, response } };
      if (submit) {
        next.kind = 'attempt';
        next.body = `${essay.question}\n\nYour submission:\n${response.trim() || 'No response'}\n\nSample response:\n${essay.sample}`;
      }
      onSaved(await saveItem(next, exam));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save. Keep this window open and try again.');
      setSaving(false);
    }
  }
  function leave() {
    if (!saving && (response === data.response || window.confirm('Discard unsaved writing?'))) onClose();
  }
  return <WorkspaceDialog label="Essay" onClose={leave}>
    <div className="workspace-dialog-panel study-form studio">
      <h2>{essay.question}</h2>
      {seconds !== null && (seconds ? <p role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} remaining</p>
        : <p role="status">Time is up. Your response is locked.</p>)}
      {essay.sourceIndexes.map(i => <blockquote key={i}>
        <strong>{exam.sources[i].title}{exam.sources[i].page_index != null && `, page ${exam.sources[i].page_index! + 1}`}</strong>
        <p>{exam.sources[i].quote}</p>
      </blockquote>)}
      <h3>Rubric · one point each</h3>
      <ul className="list-disc pl-5">{essay.rubric.map(rule => <li key={rule}>{rule}</li>)}</ul>
      <label>Your essay<textarea rows={9} value={response} maxLength={limit} disabled={saving || seconds === 0}
        onChange={event => { if (!deadline || Date.now() < deadline) setResponse(event.target.value); }} /></label>
      <p>{response.length}/{limit} characters. Save before leaving. Submission locks your work for self-assessment.</p>
      {error && <p role="alert">{error}</p>}
      <div className="study-actions">
        <button disabled={saving} onClick={leave}>Close</button>
        <button disabled={saving} onClick={() => finish(false)}>Save and close</button>
        <button className="studio-primary" disabled={saving || (!response.trim() && seconds !== 0)}
          onClick={() => finish(true)}>Submit essay</button>
      </div>
    </div>
  </WorkspaceDialog>;
}
