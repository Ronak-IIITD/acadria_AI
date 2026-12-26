import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { StudyFile } from '../types';
import { studyTitle, type QuizQuestion } from '../domain/studyTypes';
import { canStudy } from '../lib/documentStatus';
import { hasMathEvidence, mathKey, mathQuiz, verifiedRows } from '../services/measurements';
import {
  practiceHistory, attemptDraft, examData, formats, labels, quizData, request, saveItem, mistakePrompt, questionSources,
  deckData, reviewTopics,
  type CollaborativeNote, type Draft, type Item, type Source,
} from '../services/library';
import QuizTaker from './QuizTaker';
import TimedTest from './TimedTest';
import { WrittenDetail, WrittenEditor, writtenScore, writtenLabel, readWritten, codeLanguages } from './WrittenAssessment';
import WorkspaceDialog from './WorkspaceDialog';
import StudioDocument from './StudioDocument';
import { addTextSource, textName } from './FileUpload';
import '../styles/studio.css';

export type StudyDestination = 'Library' | 'Review' | 'Planner' | 'Progress';
type Tab = StudyDestination | 'Create' | 'Open shared';

export function dueCount(entry: Item) {
  if (entry.kind !== 'cards' || entry.job) return 0;
  const deck = deckData.safeParse(entry.data).data;
  return deck?.cards.filter(card => !card.nextReviewDate || Date.parse(card.nextReviewDate) <= Date.now()).length ?? 0;
}

export function openTasks(items: Item[]) {
  return items.filter(entry => entry.kind === 'task' && entry.data?.done !== true).map(entry => {
    const due = entry.data?.due;
    if (typeof due !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(due)) return { entry, date: undefined };
    const date = new Date(`${due}T00:00:00`);
    return { entry, date: date.getDate() === Number(due.slice(-2)) ? date : undefined };
  }).sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
}
type Props = {
  files: StudyFile[];
  selected: StudyFile[];
  initial?: Draft | Tab | Item;
  goal?: string;
  onAdded?: (files: StudyFile[]) => void;
  onClose: () => void;
  onSource: (source: Source) => void;
  onAskTutor?: (question: string, sources: Source[]) => void;
};
const message = (error: unknown) => error instanceof Error ? error.message : 'Please try again.';
const date = (item: Item) => new Date(item.updated_at).toLocaleDateString();
const jobLabels = { running: 'Generating…', completed: 'Preview ready', failed: 'Generation failed', cancelled: 'Generation cancelled' };

function StudyCalendar({ items, history, open }: {
  items: Item[]; history: ReturnType<typeof practiceHistory>; open: (item: Item) => void;
}) {
  const [month, setMonth] = useState(() => new Date());
  const year = month.getFullYear();
  const index = month.getMonth();
  const prefix = `${year}-${String(index + 1).padStart(2, '0')}-`;
  const days = Array.from({ length: new Date(year, index + 1, 0).getDate() }, (_, i) => ({
    date: new Date(year, index, i + 1), tasks: [] as Item[], quizzes: 0,
  }));
  for (const task of items) {
    const due = task.data?.due;
    if (task.kind !== 'task' || typeof due !== 'string' || !due.startsWith(prefix) || !/^\d{4}-\d\d-\d\d$/.test(due)) continue;
    days[Number(due.slice(-2)) - 1]?.tasks.push(task);
  }
  for (const { entry } of history.attempts) {
    const date = new Date(entry.updated_at);
    if (date.getFullYear() === year && date.getMonth() === index) days[date.getDate() - 1].quizzes++;
  }
  const agenda = days.filter(day => day.tasks.length || day.quizzes);
  return <section aria-label="Study calendar">
    <h3 aria-live="polite">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
    <div className="studio-row">
      <button onClick={() => setMonth(new Date(year, index - 1, 1))}>Previous month</button>
      <button onClick={() => setMonth(new Date())}>Today</button>
      <button onClick={() => setMonth(new Date(year, index + 1, 1))}>Next month</button>
    </div>
    {!agenda.length && <p>No tasks due or quizzes recorded this month.</p>}
    {agenda.map(({ date, tasks, quizzes }) => <div key={date.getDate()} className="border-t py-2">
      <strong>{date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
      {!!quizzes && <p>{quizzes} quiz {quizzes === 1 ? 'attempt' : 'attempts'}</p>}
      {tasks.map(task => <div key={task.id}>{task.data?.done === true ? 'Done' : 'Due'} ·
        <button className="text-accent" onClick={() => open(task)}>{task.title}</button>
      </div>)}
    </div>)}
  </section>;
}

function printText(draft: Draft) {
  const output = document.createElement('article');
  output.className = 'studio-print';
  output.textContent = `${draft.title}\n\n${draft.body}`;
  document.body.append(output);
  try { window.print(); } finally { output.remove(); }
}

export default function StudyStudio({ files, selected, initial = 'Library', goal, onClose, onSource, onAdded, onAskTutor }: Props) {
  const initialItem = typeof initial === 'object' && 'revision' in initial ? initial : undefined;
  const [tab, setTab] = useState<Tab>(typeof initial === 'string' ? initial : 'Library');
  const [items, setItems] = useState<Item[]>();
  const [draft, setDraft] = useState<Draft | undefined>(initialItem ?? (typeof initial === 'string' ? undefined : initial));
  const [item, setItem] = useState<Item | undefined>(initialItem);
  const [editing, setEditing] = useState(typeof initial !== 'string' && !initialItem);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [editCode, setEditCode] = useState('');
  const [remote, setRemote] = useState<CollaborativeNote>();
  const [ids, setIds] = useState(() => selected.filter(canStudy).map(file => file.id));
  const [kind, setKind] = useState<keyof typeof formats | 'essay' | 'coding'>('guide');
  const written = kind === 'essay' || kind === 'coding';
  const venn = kind === 'venn';
  const diagram = venn || kind === 'scientific';
  const maxSources = venn ? 2 : 8;
  const [focus, setFocus] = useState(goal ?? '');
  const [practice, setPractice] = useState<{ draft: Draft; questions: QuizQuestion[] }>();
  const [exam, setExam] = useState<Item>();
  const [reload, setReload] = useState(0);
  const submission = useRef<{ body: string; id: string } | null>(null);
  const dirty = remote ? draft?.title !== remote.title || draft.body !== remote.body
    : editing || (draft && !item && tab !== 'Open shared');
  const confirmExit = () => !busy && (!dirty || window.confirm('Discard this unsaved draft?'));
  const close = () => { if (confirmExit()) onClose(); };

  useEffect(() => {
    if (draft || tab === 'Create' || tab === 'Open shared') return;
    const job = new AbortController();
    setItems(undefined);
    request<{ items: Item[] }>('library', 'GET', undefined, job.signal)
      .then(result => { if (!job.signal.aborted) setItems(result.items); })
      .catch(reason => { if (!job.signal.aborted) setError(message(reason)); });
    return () => job.abort();
  }, [tab, reload, draft]);

  const watching = draft ? item : tab === 'Library' ? items?.find(i => i.job?.status === 'running') : undefined;
  const runningId = watching?.job?.status === 'running' ? watching.id : undefined;
  const inDetail = !!draft;
  useEffect(() => {
    if (!runningId || busy) return;
    const controller = new AbortController();
    let timer: number;
    async function poll(id: string) {
      try {
        const next = await request<Item>(`studio/jobs/${id}`, 'GET', undefined, controller.signal);
        if (controller.signal.aborted) return;
        if (next.job?.status === 'running') {
          timer = window.setTimeout(() => poll(id), 3000);
        }
        if (inDetail) {
          setDraft(next);
          setItem(next);
        } else {
          setItems(old => old?.map(i => i.id === id ? next : i));
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(`${message(reason)} Reopen Library to refresh status.`);
      }
    }
    if (inDetail) void poll(runningId);
    else timer = window.setTimeout(() => poll(runningId), 3000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [runningId, inDetail, busy]);

  function go(next: Tab) {
    if (!confirmExit()) return;
    setTab(next);
    setItem(undefined);
    setDraft(undefined);
    setEditing(false);
    setError('');
    setCode('');
    setEditCode('');
    setRemote(undefined);
    setReload(n => n + 1);
  }

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setError('');
    setBusy(label);
    try { await action(); }
    catch (reason) {
      if (remote && reason instanceof Error && 'status' in reason && reason.status === 404) {
        setError('Edit access was revoked or the note was deleted. Copy any unsaved changes before leaving.');
      } else setError(message(reason));
    }
    finally { setBusy(''); }
  }

  function open(saved: Item) {
    setDraft(saved);
    setItem(saved);
    setCode('');
    setEditCode('');
    setEditing(false);
    setError('');
  }

  function collaborate(changes?: CollaborativeNote) {
    if (!changes && !confirmExit()) return;
    void run(changes ? 'Saving…' : 'Opening…', async () => {
      const note = await request<CollaborativeNote>('library/collaboration', changes ? 'PUT' : 'POST',
        { token: code.trim(), ...changes });
      setRemote(note);
      setDraft({ title: note.title, body: note.body, kind: 'note', sources: [] });
      setEditing(true);
    });
  }

  const save = (next: Draft, previous?: Item) => run('Saving…', async () => open(await saveItem(next, previous)));
  function changeJob(entry: Item, action: 'cancel' | 'retry' | 'save') {
    void run('Updating generation…', async () => {
      open(await request<Item>(`studio/jobs/${entry.id}/${action}?revision=${entry.revision}`, 'POST'));
    });
  }
  const history = practiceHistory(tab === 'Progress' || tab === 'Planner' ? items ?? [] : []);
  const submissions = tab === 'Progress' ? items?.filter(i => i.kind === 'attempt' && writtenLabel(i)) : [];
  const Exam = writtenLabel(exam) ? WrittenEditor : TimedTest;
  const start = (entry: Draft, questions: Array<Omit<QuizQuestion, 'id' | 'options'> & { options?: string[] | null }>) =>
    setPractice({ draft: entry, questions: questions.map((q, i) => ({ ...q, id: String(i), options: q.options ?? undefined })) });
  const rows = item?.kind === 'table' && !item.job && verifiedRows(item);
  const parsedQuiz = draft?.kind === 'quiz' && quizData.safeParse(draft.data).data;
  const quiz = parsedQuiz && draft && hasMathEvidence(parsedQuiz.questions, draft.sources) &&
    (!parsedQuiz.questions[0].math || mathKey(parsedQuiz.questions) === draft.body) && parsedQuiz;
  const test = item?.kind === 'exam' && examData.safeParse(item.data).data;
  const shareable = item && !item.job && !['quiz', 'attempt', 'cards', 'task', 'exam', 'space'].includes(item.kind);
  const readOnly = tab === 'Open shared';
  const visible = tab === 'Review' ? items?.filter(dueCount)
    : tab === 'Planner' ? items && openTasks(items).map(task => task.entry)
    : items?.filter(i => `${i.title} ${i.body} ${labels[i.kind]}`.toLowerCase().includes(search.trim().toLowerCase()));
  const ready = files.filter(canStudy);
  const focusTopics = tab === 'Progress' ? reviewTopics(history.attempts, ready) : [];
  function startFollowUp(files: string[], questions: string[]) {
    setKind('quiz');
    setIds(files);
    setFocus(`New questions about: ${questions.join(' ')}`.slice(0, 500));
    go('Create');
  }

  return <>
    <WorkspaceDialog label="Study Studio" onClose={close}>
      <div className="workspace-dialog-panel study-form studio">
        <header className="studio-row">
          <h2>Study Studio</h2>
          <button aria-label="Close Studio" onClick={close} disabled={!!busy}><X size={19} /></button>
        </header>
        <nav aria-label="Studio tools">
          {(['Library', 'Create', 'Review', 'Planner', 'Progress', 'Open shared'] as const).map(name =>
            <button key={name} disabled={!!busy} aria-pressed={tab === name && !draft} onClick={() => go(name)}>{name}</button>)}
        </nav>
        {error && <p role="alert">{error} {!draft && !items && <button onClick={() => go(tab)}>Retry</button>}</p>}
        {busy && <p role="status">{busy}</p>}
        <fieldset className="studio-pane" disabled={!!busy}>
          {draft ? editing ? <form className="studio-pane" onSubmit={event => {
            event.preventDefault();
            if (remote) collaborate({ revision: remote.revision, title: draft.title, body: draft.body });
            else save(draft, item);
          }}>
            {remote && <p role="status">Shared note · Revision {remote.revision}{dirty ? ' · Unsaved changes' : ' · Saved'}</p>}
            <label>Title<input required maxLength={200} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
            {draft.kind === 'task' && <label>Due date<input type="date" value={String(draft.data?.due ?? '')}
              onChange={e => setDraft({ ...draft, data: { ...draft.data, due: e.target.value } })} /></label>}
            <label>Text<textarea maxLength={64000} rows={9} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
            {!!draft.sources.length && <p>Keeping {draft.sources.length} references from the original material. Check them after editing.</p>}
            {item?.shared && <p>Saving revokes the existing access code.</p>}
            {item?.edit_shared && <p>Saving as owner revokes the edit code.</p>}
            <div className="study-actions">
              {item && <button type="button" onClick={() => open(item)}>Cancel</button>}
              {remote && <button type="button" onClick={() => collaborate()}>Reload latest</button>}
              <button type="submit" disabled={!draft.title.trim() || draft.body.length > 64000 || (!!remote && !dirty)}>
                {remote ? 'Save changes' : 'Save'}
              </button>
            </div>
          </form> : <>
            <header>
              <p>{readOnly ? 'Shared text' : writtenLabel(draft) ?? labels[draft.kind]}{item && ` · Revision ${item.revision} · ${date(item)}`}</p>
              <h2>{draft.title}</h2>
            </header>
            {item?.job && <>
              <p role="status">{jobLabels[item.job.status]} · Attempt {item.job.attempt} of 3</p>
              {item.job.error && <p role="alert">{item.job.error}</p>}
              {item.job.status === 'running' ? <>
                <p>You can close Studio and return to Library. Cancelling discards the result.{!['venn', 'scientific'].includes(item.kind) && ' The provider may still finish processing.'}</p>
                <button onClick={() => changeJob(item, 'cancel')}>Cancel generation</button>
              </> : item.job.status === 'completed' ?
                <div className="studio-row">
                  <button className="studio-primary" onClick={() => changeJob(item, 'save')}>Save to library</button>
                  {quiz && <button onClick={() => start(item, quiz.questions)}>Start quiz</button>}
                </div> :
                item.job.attempt < 3 ? <button onClick={() => changeJob(item, 'retry')}>Retry generation</button> :
                <p>Attempt limit reached. Start a new generation from Create.</p>}
            </>}
            {!readOnly && !item?.job && <div className="studio-row">
              {!item && <button className="studio-primary" onClick={() => save(draft)}>Save to library</button>}
              {quiz && <button className="studio-primary" onClick={() => start(draft, quiz.questions)}>Start quiz</button>}
              {item && rows && <button className="studio-primary" onClick={() => save(mathQuiz(item, rows))}>
                Create math quiz
              </button>}
              {item && rows && <button onClick={() => save(mathQuiz(item, rows, true))}>Create symbolic math quiz</button>}
              {item && ['note', 'task'].includes(item.kind) && <button onClick={() => setEditing(true)}>Edit</button>}
              {item?.kind === 'note' && onAdded && item.body.trim() && <button onClick={() => {
                if (!window.confirm('Upload this revision as a separate text source and select it for study? It will not follow later edits. Cloud chat and study tools send source text to OpenRouter.')) return;
                void run('Adding source…', async () => {
                  const name = `${textName(item.title).slice(0, 60) || 'Note'} - revision ${item.revision}`;
                  const file = await addTextSource(name, item.body);
                  onAdded([file]);
                  onClose();
                });
              }}>Add as source</button>}
              {item && shareable && item.kind !== 'note' && <button onClick={() => {
                setDraft({ kind: 'note', title: item.title, body: item.body, sources: item.sources });
                setItem(undefined);
                setEditing(true);
              }}>Edit as note</button>}
              {item && !['attempt', 'exam'].includes(item.kind) && <button onClick={() => save({ ...item, title: studyTitle(`Copy of ${item.title}`) })}>Duplicate</button>}
              {draft.kind !== 'exam' && (draft.kind !== 'quiz' || quiz || writtenLabel(item)) && <>
                <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(draft.title + '\n\n' + draft.body)}`}
                  download="acadira.txt">{quiz ? 'Download answer key' : 'Download text'}</a>
                <button onClick={() => printText(draft)}>
                  {quiz ? 'Print answer key' : 'Print or save PDF'}
                </button>
              </>}
            </div>}
            {item?.job && item.job.status !== 'completed' ?
              <p>Sources: {item.sources.map(s => s.title).join(', ')}</p> :
              item && writtenLabel(item) ? <WrittenDetail item={item} key={`${item.id}:${item.revision}`}
                onSource={source => { onClose(); onSource(source); }}
                save={next => save(next, item)} start={minutes => {
                  if (item.kind === 'exam') return setExam(item);
                  void run('Starting exercise…', async () => {
                    const started = Date.now();
                    const key = item.data?.coding ? 'coding' : 'essay';
                    const session = await saveItem({ kind: 'exam', title: studyTitle(`Writing: ${item.title}`),
                      sources: item.sources, body: '', data: { [key]: item.data?.[key], response: '', started,
                        deadline: minutes ? started + minutes * 60000 : undefined } });
                    open(session);
                    setExam(session);
                  });
                }} /> :
              item?.kind === 'exam' ? test && hasMathEvidence(test.questions, item.sources) ?
              <button className="studio-primary" onClick={() => setExam(item)}>Resume test</button> :
              <p role="alert">This test is incomplete.</p> :
              quiz ? <>
                <p>{quiz.questions.length} questions. Practice shows feedback after each answer. A timed test waits until submission.</p>
                {item && !item.job && <form className="studio-row" onSubmit={event => {
                  event.preventDefault();
                  const minutes = Number(new FormData(event.currentTarget).get('minutes'));
                  void run('Starting test…', async () => {
                    const started = Date.now();
                    const test = await saveItem({ title: studyTitle(`Timed test: ${item.title}`), body: '',
                      kind: 'exam', sources: item.sources, data: { started, deadline: started + minutes * 60000,
                        questions: quiz.questions, answers: quiz.questions.map(q => q.type === 'multi-select' ? [] : '') } });
                    open(test);
                    setExam(test);
                  });
                }}>
                  <label>Minutes<input type="number" min="1" max="180" required defaultValue="15" name="minutes" /></label>
                  <button>Start timed test</button>
                </form>}
              </> : draft.kind === 'quiz' && !readOnly ? <p role="alert">This quiz or its evidence is incomplete.</p> :
              readOnly ? <div className="whitespace-pre-wrap">{draft.body}</div> :
              <StudioDocument key={item?.id ?? 'preview'} draft={draft} onSource={source => {
                if (confirmExit()) { onClose(); onSource(source); }
              }} update={item && !item.job ? next => save(next, item) : undefined} />}
            {shareable && <details>
              <summary>Share text{item.shared && ' · Active'}</summary>
              <div aria-label="Sharing preview" className="whitespace-pre-wrap max-h-52 overflow-auto">
                {`${item.title}\n\n${item.body}`}
              </div>
              <p>Anyone signed in with this code can read the title and text, including any private details you wrote.
                Original files stay private. Revoking access cannot erase saved copies.</p>
              <button onClick={() => run('Creating code…', async () => {
                const grant = await request<{ token: string }>(`library/${item.id}/share?revision=${item.revision}`, 'POST');
                setItem({ ...item, shared: true });
                setCode(grant.token);
              })}>{item.shared ? 'Replace code' : 'Create code'}</button>
              {code && <label>Access code<input readOnly value={code} onFocus={e => e.target.select()} /></label>}
              {item.shared && <button onClick={() => run('Revoking…', async () => {
                await request(`library/${item.id}/share?revision=${item.revision}`, 'DELETE');
                setItem({ ...item, shared: false });
                setCode('');
              })}>Revoke access</button>}
            </details>}
            {item?.kind === 'note' && !item.job && !item.data && <details>
              <summary>Collaborate{item.edit_shared && ' · Active'}</summary>
              <p>Anyone signed in with this edit code can read and change the title and text. Files and references stay private.
                Each edit revokes read access. Saving as owner also revokes edit access.</p>
              <button onClick={() => run('Creating edit code…', async () => {
                const grant = await request<{ token: string }>(`library/${item.id}/edit-code?revision=${item.revision}`, 'POST');
                setItem({ ...item, edit_shared: true });
                setEditCode(grant.token);
              })}>{item.edit_shared ? 'Replace edit code' : 'Create edit code'}</button>
              {editCode && <label>Edit code<input readOnly value={editCode} onFocus={e => e.target.select()} /></label>}
              {item.edit_shared && <button onClick={() => run('Revoking…', async () => {
                await request(`library/${item.id}/edit-code`, 'DELETE');
                setItem({ ...item, edit_shared: false });
                setEditCode('');
              })}>Revoke edit access</button>}
            </details>}
            {item && item.job?.status !== 'running' && <button className="text-error justify-self-start" onClick={() => {
              if (window.confirm('Delete this saved item and revoke any shared access?')) void run('Deleting…', async () => {
                await request(`library/${item.id}?revision=${item.revision}`, 'DELETE');
                setItem(undefined);
                setDraft(undefined);
                setCode('');
                setEditCode('');
                setTab('Library');
              });
            }}>Delete item</button>}
          </> : tab === 'Create' ? <form className="studio-pane" onSubmit={event => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void run('Starting generation…', async () => {
              const payload = {
                kind: written ? 'quiz' : kind, essay: kind === 'essay' || undefined,
                code_language: kind === 'coding' ? fields.get('code_language') : undefined,
                document_ids: ids,
                source_versions: Object.fromEntries(ready.filter(f => ids.includes(f.id)).map(f => [f.id, f.sourceVersion ?? null])),
                ...(diagram ? { count: venn ? 2 : 1 } : { focus, language: fields.get('language'),
                  count: written ? 1 : Number(fields.get('count')), difficulty: fields.get('difficulty') }),
              };
              const body = JSON.stringify(payload);
              if (submission.current?.body !== body) submission.current = { body, id: crypto.randomUUID() };
              try {
                open(await request<Item>(`studio/jobs/${submission.current.id}`, 'POST', payload));
                submission.current = null;
              } catch (reason) {
                throw new Error(`${message(reason)} Check Library before retrying.`);
              }
            });
          }}>
            <label>Format<select value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
              {Object.entries(formats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              <option value="essay">Essay</option>
              <option value="coding">Coding exercise</option>
            </select></label>
            <fieldset>
              <legend>Sources · {ids.length} selected</legend>
              <div className="study-space-files">{ready.map(file => <label key={file.id}>
                <input type="checkbox" checked={ids.includes(file.id)} onChange={e =>
                  setIds(e.target.checked ? [...ids, file.id] : ids.filter(id => id !== file.id))} />
                {file.name}{file.status === 'partial' && ' · partial text'}
              </label>)}</div>
              <p>Select {kind === 'comparison' ? '2' : '1'}–{maxSources} files. Studio samples passages and can miss details. Check the references.</p>
            </fieldset>
            {kind === 'scientific' ? <div>
              {ids.length > 1 && <>
                <p>Each source must contribute a step. Uncheck and reselect a file to move it to the end.</p>
                <ol className="list-decimal pl-5 mb-3" aria-label="Source order">
                  {ids.map(id => <li key={id}>{ready.find(f => f.id === id)?.name ?? 'Unavailable source'}</li>)}
                </ol>
              </>}
              <p>Show a process or cycle with 2–12 linked steps. Include one line per step, in order:</p>
              <code className="whitespace-pre-wrap">{'Ice -> melts into -> Liquid water\nLiquid water -> evaporates into -> Water vapor'}</code>
              <p>Match each end label to the next start exactly. Only the last step can return to the start.
                Use up to 60 characters per label. Studio reads these lines without an AI provider.</p>
            </div> : venn ? <div>
              <p>Include exactly two named sets, one per line. If you select two files, put one set in each.</p>
              <code className="whitespace-pre-wrap">{'North: {Oak, Ash}\nSouth: {Ash, Elm}'}</code>
              <p>Use 1–20 distinct members per set, separated by a comma and space. Names and members are case-sensitive.
                Studio compares the lists directly without sending them to an AI provider.</p>
            </div> : <>
            <label>Focus<input maxLength={500} value={focus} onChange={e => setFocus(e.target.value)} placeholder="Optional topic or study goal" /></label>
            <div className="studio-fields">
              {kind === 'coding' ? <label>Programming language<select name="code_language" required>
                {codeLanguages.map(language => <option key={language}>{language}</option>)}
              </select></label> : kind === 'essay' ? <p>One writing prompt with evidence and a self-assessment rubric.</p> :
                <label>{kind === 'quiz' ? 'Questions' : kind === 'cards' ? 'Cards' : kind === 'table' ? 'Rows' : 'Sections'}
                  <input type="number" name="count" min={kind === 'table' ? 2 : 1} max={12} defaultValue={5} required /></label>}
              <label>Difficulty<select name="difficulty">{['mixed', 'easy', 'medium', 'hard'].map(d => <option key={d}>{d}</option>)}</select></label>
              <label>Language<input name="language" defaultValue="English" maxLength={50} required /></label>
            </div>
            {kind === 'table' && <p>Choose 2–12 lines with the same unit, each written like “Willow: 3.20 g”. Use distinct labels and one measurement per line.</p>}
            {kind === 'coding' && <p>Write one function, then assess it against a sample solution and a rubric. Studio does not run code.</p>}
            </>}
            <p>Studio keeps your request and private preview in Library until you save or delete it. One generation can run at a time.</p>
            <button className="studio-primary" disabled={ids.length < (kind === 'comparison' ? 2 : 1) || ids.length > maxSources ||
              ids.some(id => !ready.some(f => f.id === id))}>Generate</button>
          </form> : readOnly ? <form className="studio-pane" onSubmit={event => {
            event.preventDefault();
            void run('Opening…', async () => {
              const text = await request<Pick<Draft, 'title' | 'body' | 'kind'>>('library/shared', 'POST', { token: code.trim() });
              setDraft({ ...text, sources: [] });
              setCode('');
            });
          }}>
            <label>Access code<input autoComplete="off" required value={code} onChange={e => setCode(e.target.value)} /></label>
            <button className="studio-primary">Read</button>
            <button type="button" disabled={!code.trim()} onClick={() => collaborate()}>Open for editing</button>
          </form> : tab === 'Progress' ? <>
            {items && <StudyCalendar items={items} history={history} open={open} />}
            {!!submissions?.length && <section>
              <h3>Self-assessed work</h3>
              {submissions.map(entry => {
                const data = readWritten(entry);
                return <div key={entry.id} className="studio-entry">
                  <button onClick={() => open(entry)}>{entry.title}</button>
                  <span>{data ? writtenScore(data) : 'Incomplete submission'}</span>
                </div>;
              })}
            </section>}
            {!!focusTopics.length && <section aria-label="Practice focus">
              <h3>Practice focus</h3>
              <p>From unresolved missed questions in saved attempts. This is not a mastery score.</p>
              {focusTopics.map(topic => {
                const label = `${topic.source.title}${topic.page ? ` · p. ${topic.page}` : ''}`;
                return <div key={topic.key} className="studio-row">
                  <p><strong>{label}</strong> · {topic.count} unresolved {topic.count === 1 ? 'question' : 'questions'}</p>
                  <button aria-label={`Review ${label}`} onClick={() => { onClose(); onSource(topic.source); }}>
                    {topic.page ? 'Review page' : 'Review source'}</button>
                  <button aria-label={`Follow-up quiz for ${label}`}
                    onClick={() => startFollowUp([topic.source.document_id], topic.questions)}>Follow-up quiz</button>
                </div>;
              })}
            </section>}
            <h3>Quiz history</h3>
            {!!history.streak && <p>Practice streak: {history.streak} {history.streak === 1 ? 'day' : 'days'} in a row through today or yesterday, in your local time.</p>}
            {!history.attempts.length && items && <p>Finish a quiz to see your results here.</p>}
            {!!history.attempts.length && <p>{history.score}/{history.total} correct across {history.attempts.length} {history.attempts.length === 1 ? 'attempt' : 'attempts'}
              {' · '}{history.days} {history.days === 1 ? 'day' : 'days'} of quiz practice, including retries.</p>}
            {history.attempts.map(({ entry, score, total, seconds, missed, unknown, unresolved }) => {
              const followUps = [...new Set(unresolved.flatMap(q => questionSources(q, entry.sources, ready) ?? [])
                .map(ref => ref.document_id))];
              return <section key={entry.id}>
              <h3>{entry.title}</h3>
              <p>{date(entry)} · {score}/{total} correct · {seconds}s{unknown ? ` · ${unknown} marked unknown` : ''}</p>
              {unresolved.map((q, index) => {
                const sources = onAskTutor ? questionSources(q, entry.sources, ready) : null;
                return <div key={index} className="studio-row">
                  <p>Needs review: {q.question}</p>
                  {sources && <button aria-label={`Explain with tutor: ${q.question}`}
                    onClick={() => onAskTutor?.(mistakePrompt(q, entry.title), sources)}>Explain with tutor</button>}
                </div>;
              })}
              {!!missed.length && (entry.sources.every(ref => ready.some(f =>
                f.id === ref.document_id && f.sourceVersion === ref.source_version)) ? <>
                  <button onClick={() => start(entry, missed)}>Practice missed ({missed.length})</button>
                  {!!followUps.length && <button onClick={() => startFollowUp(followUps, unresolved.map(q => q.question))}>
                    Create follow-up quiz</button>}
                </> : <p>Source version unavailable. You can still read this result in Library.</p>)}
            </section>;
            })}
          </> : <>
            {tab === 'Review' ? <h3>Due flashcards</h3> : <div className="studio-row">
              {tab === 'Planner' ? <h3>Open tasks</h3> :
                <input type="search" aria-label="Search library" placeholder="Search saved work" value={search} onChange={e => setSearch(e.target.value)} />}
              {(['note', 'task'] as const).map(kind => (tab === 'Library' || kind === 'task') && <button key={kind} onClick={() => {
                setDraft({ kind, title: '', body: '', sources: [] });
                setEditing(true);
              }}>New {kind}</button>)}
            </div>}
            {visible?.length === 0 && <p>{tab === 'Review' ? 'No cards due. Open Create to make a deck.'
              : tab === 'Planner' ? 'No open tasks.'
              : search ? 'No matches.' : 'Save a note, set a task or create a study guide from your files.'}</p>}
            {visible?.map(entry => <div key={entry.id} className="studio-entry">
              {entry.kind === 'task' && <input type="checkbox" aria-label={`Complete ${entry.title}`}
                checked={entry.data?.done === true} onChange={e => void run('Updating…', async () => {
                  const next = await saveItem({ ...entry, data: { ...entry.data, done: e.target.checked } }, entry);
                  setItems(old => old?.map(i => i.id === next.id ? next : i));
                })} />}
              <button aria-label={entry.title} onClick={() => open(entry)}>
                <strong>{entry.title}</strong>
                <small>{writtenLabel(entry) ?? labels[entry.kind]} · {tab === 'Review' ? `${dueCount(entry)} due`
                  : entry.kind === 'task' && entry.data?.due ? `Due ${String(entry.data.due)}`
                  : tab === 'Planner' ? 'No due date' : date(entry)}
                  {entry.job && ` · ${jobLabels[entry.job.status]}`}
                  {entry.shared && ' · Shared'}{entry.edit_shared && ' · Edit access active'}</small>
              </button>
            </div>)}
            {tab === 'Planner' && items && <StudyCalendar items={items} history={history} open={open} />}
          </>}
          {!items && !error && !draft && tab !== 'Create' && tab !== 'Open shared' && <p role="status">Loading saved work…</p>}
        </fieldset>
      </div>
    </WorkspaceDialog>
    {exam && <Exam exam={exam} onClose={() => setExam(undefined)} onSaved={next => {
      setExam(undefined);
      open(next);
    }} />}
    {practice && <QuizTaker quiz={{ id: 'practice', userId: '', documentId: practice.draft.sources[0]?.document_id,
      questions: practice.questions, totalQuestions: practice.questions.length }}
      sources={practice.draft.sources}
      onSource={ref => {
        if (!window.confirm('Leave practice and open this source? Unfinished answers and unsaved drafts will be lost.')) return;
        onClose();
        onSource(ref);
      }}
      onClose={() => { setPractice(undefined); setReload(n => n + 1); }}
      onRecord={async result => { await saveItem(attemptDraft(practice.draft.title, practice.draft.sources, result)); }} />}
  </>;
}
