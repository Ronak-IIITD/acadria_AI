import { useEffect, useRef, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import type { StudyFile } from '../types';
import { clearSpaceChatHistory } from '../lib/chatHistory';
import { spacesKey } from '../lib/studyStorage';
import { examCalendar } from '../lib/examCalendar';
import { canStudy } from '../lib/documentStatus';
import { fileSource, request, saveItem, type Item } from '../services/library';
import WorkspaceDialog from './WorkspaceDialog';
import './StudySpaces.css';

export interface StudySpace {
  id: string;
  name: string;
  ids: string[];
  goal?: string;
  examDate?: string;
  folder?: string;
  pinned?: boolean;
  archived?: boolean;
}

function countdown(examDate: string, today: Date) {
  const exam = new Date(examDate);
  if (!Number.isFinite(exam.getTime()) || !exam.toISOString().startsWith(examDate)) return null;
  // Compare calendar dates, so daylight saving changes never add or subtract a day.
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = (exam.getTime() - start) / 86400000;
  if (!days) return 'Today';
  return `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ${days > 0 ? 'left' : 'ago'}`;
}

export function readSpaces(key: string): StudySpace[] | null {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(data) && data.every(space =>
      typeof space?.id === 'string' && space.id && typeof space.name === 'string' &&
      (space.goal === undefined || typeof space.goal === 'string') &&
      (space.examDate === undefined || (typeof space.examDate === 'string' && /^\d{4}-\d\d-\d\d$/.test(space.examDate))) &&
      (space.folder === undefined || typeof space.folder === 'string') &&
      (space.pinned === undefined || typeof space.pinned === 'boolean') &&
      (space.archived === undefined || typeof space.archived === 'boolean') &&
      Array.isArray(space.ids) && space.ids.every((id: unknown) => typeof id === 'string')
    )) return data;
  } catch {
    // Leave unreadable storage intact.
  }
  return null;
}

export function removeSpaceSource(owner: string, documentId: string): boolean {
  const key = spacesKey(owner);
  const spaces = readSpaces(key);
  if (!spaces) return false;
  if (!spaces.some(space => space.ids.includes(documentId))) return true;
  try {
    const next = spaces.map(space => ({ ...space, ids: space.ids.filter(id => id !== documentId) }));
    localStorage.setItem(key, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function saveSpaceSources(owner: string, space: StudySpace, ids: string[]) {
  const key = spacesKey(owner);
  const spaces = readSpaces(key);
  const current = spaces?.find(item => item.id === space.id);
  if (!spaces || !current || JSON.stringify(current) !== JSON.stringify(space)) {
    return null;
  }
  const next = { ...space, ids };
  try {
    localStorage.setItem(key, JSON.stringify(spaces.map(item => item.id === space.id ? next : item)));
    return next;
  } catch {
    return null;
  }
}

export default function StudySpaces({ owner, files, onOpen, search = '' }: {
  owner: string;
  files: StudyFile[];
  onOpen: (space: StudySpace) => void;
  search?: string;
}) {
  const key = spacesKey(owner);
  const [spaces, setSpaces] = useState(() => readSpaces(key));
  const [draft, setDraft] = useState<StudySpace | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [backups, setBackups] = useState<Item[]>();
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterArchive = useRef(false);
  useEffect(() => {
    if (focusAfterArchive.current) {
      (archiveButton.current ?? heading.current)?.focus();
      focusAfterArchive.current = false;
    }
  }, [spaces]);

  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const midnight = new Date().setHours(24, 0, 0, 0);
    const timer = window.setTimeout(() => setToday(new Date()), midnight - Date.now());
    return () => window.clearTimeout(timer);
  }, [today]);

  const available = new Set(files.filter(canStudy).map(file => file.id));
  const selectedCount = draft?.ids.filter(id => available.has(id)).length ?? 0;
  const closeEditor = () => {
    setDraft(null);
    setError('');
  };
  const edit = (space: StudySpace) => {
    setDraft(space);
    setDeleting(false);
    setError('');
  };

  if (!spaces) return <p role="alert">Could not read spaces in this browser. Your files are still available.</p>;
  if (!files.length && !spaces.length) return null;

  const archivedCount = spaces.filter(space => space.archived).length;
  const visible = spaces.filter(space => Boolean(space.archived) === showArchived &&
    `${space.name} ${space.goal ?? ''} ${space.folder ?? ''}`.toLowerCase().includes(search))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));

  const commit = (space: StudySpace, remove = false) => {
    if (JSON.stringify(readSpaces(key)) !== JSON.stringify(spaces)) {
      setError('Spaces changed in another tab. Reload before saving.');
      return;
    }
    try {
      const next = remove ? spaces.filter(item => item.id !== space.id)
        : space.id ? spaces.map(item => item.id === space.id ? space : item)
        : [{ ...space, id: crypto.randomUUID() }, ...spaces];
      localStorage.setItem(key, JSON.stringify(next));
      if (remove) clearSpaceChatHistory(owner, space.id);
      if (!space.id || !next.some(item => item.archived)) setShowArchived(false);
      setSpaces(next);
      closeEditor();
      return true;
    } catch {
      setError('Could not save changes. Check browser storage and try again.');
    }
  };

  const toggleArchive = (space: StudySpace) => {
    if (commit({ ...space, archived: !space.archived })) focusAfterArchive.current = true;
  };

  const duplicate = (space: StudySpace) => {
    const names = new Set(spaces.map(item => item.name.toLowerCase()));
    let name, index = 1;
    do {
      const suffix = index === 1 ? ' (copy)' : ` (copy ${index})`;
      name = space.name.slice(0, 60 - suffix.length).trimEnd() + suffix;
      index++;
    } while (names.has(name.toLowerCase()));
    return commit({ ...space, name, id: '', pinned: undefined, archived: undefined });
  };

  async function transfer(space?: StudySpace) {
    if (working) return;
    if (space && !window.confirm('Save this space’s name, goal, folder, exam date and source references in your private Studio library? Chats stay in this browser. Later edits won’t sync.')) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      if (space) {
        const { name, goal, folder, examDate } = space;
        const sources = space.ids.map(id => fileSource(files.find(f => f.id === id)!));
        await saveItem({ kind: 'space', title: name, sources, data: { goal, folder, examDate },
          body: [folder, goal, examDate, 'Restore from Study spaces on Home.'].filter(Boolean).join('\n') });
        setNotice('Backup saved. Manage or delete it in Study Studio.');
      } else {
        const { items } = await request<{ items: Item[] }>('library');
        setBackups(items.filter(item => item.kind === 'space'));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not access backups.');
    } finally { setWorking(false); }
  }

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const name = draft.name.trim();
    if (!deleting && spaces.some(space => space.id !== draft.id && space.name.toLowerCase() === name.toLowerCase())) {
      setError('Choose a different name. This space already exists.');
      return;
    }
    commit({ ...draft, name, goal: draft.goal?.trim() || undefined, examDate: draft.examDate || undefined,
      folder: draft.folder?.trim() || undefined }, deleting);
  };

  return (
    <section className="study-spaces" aria-label="Study spaces">
      <div className="study-hub-materials-heading">
        <h2 ref={heading} tabIndex={-1}>Study spaces</h2>
        <button type="button" disabled={working} onClick={() => transfer()}>Restore backup</button>
        {archivedCount > 0 && <button ref={archiveButton} type="button" aria-pressed={showArchived}
          onClick={() => setShowArchived(!showArchived)}>Archived ({archivedCount})</button>}
        <button type="button" disabled={!available.size} onClick={() => edit({ id: '', name: '', ids: [] })}>
          <Plus size={16} aria-hidden="true" />New space
        </button>
      </div>
      {working && <p role="status">Accessing Studio library…</p>}
      {notice && <p role="status">{notice}</p>}
      {backups && <WorkspaceDialog label="Restore space" onClose={() => setBackups(undefined)}>
        <div className="workspace-dialog-panel study-form">
          <h2>Restore space</h2>
          <p>Creates a separate copy in this browser without chat history.</p>
          {!backups.length && <p>No space backups saved.</p>}
          {backups.map(item => {
            const { goal, folder, examDate } = item.data ?? {};
            const valid = item.sources.length && item.sources.every(ref => files.some(file =>
              canStudy(file) && file.id === ref.document_id && file.sourceVersion === ref.source_version));
            return <section key={item.id}>
              <strong>{item.title}</strong> · {new Date(item.updated_at).toLocaleString()}
              {valid ? <button type="button" onClick={() => {
                const restored = { id: '', name: item.title.slice(0, 60), ids: item.sources.map(s => s.document_id),
                  goal: typeof goal === 'string' ? goal.slice(0, 240) : undefined,
                  folder: typeof folder === 'string' ? folder.slice(0, 60) : undefined,
                  examDate: typeof examDate === 'string' && /^\d{4}-\d\d-\d\d$/.test(examDate) ? examDate : undefined };
                const conflict = spaces.some(s => s.name.toLowerCase() === restored.name.toLowerCase());
                if (conflict ? duplicate(restored) : commit(restored)) setBackups(undefined);
              }}>Restore {item.title}</button> : <p>Source version unavailable.</p>}
            </section>;
          })}
          {error && <p role="alert">{error}</p>}
          <button onClick={() => setBackups(undefined)}>Close</button>
        </div>
      </WorkspaceDialog>}
      {!spaces.length && <p>Group related materials to study them in one chat.</p>}
      {spaces.length > 0 && !visible.length && <p>{search ? 'No matching spaces.' : 'All spaces are archived.'}</p>}
      {!draft && !backups && error && <p role="alert">{error}</p>}
      <ul>
        {visible.map(space => {
          const ids = space.ids.filter(id => available.has(id));
          const pin = space.pinned ? 'Unpin' : 'Pin';
          const archive = space.archived ? 'Restore' : 'Archive';
          const calendar = space.examDate && examCalendar(space.id, space.name, space.examDate);
          return (
            <li key={space.id} className="space-card">
              <button type="button" title={space.name} disabled={!ids.length} onClick={() => onOpen(space)}>
                <span className="space-notebook" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate">{space.name}</span>
                  {space.folder && <small className="truncate" title={space.folder}>{space.folder}</small>}
                  <small>{ids.length} {ids.length === 1 ? 'source' : 'sources'}</small>
                  {space.examDate && <small>Exam <time dateTime={space.examDate}>{space.examDate}</time>
                    <span className="block">{countdown(space.examDate, today)}</span>
                  </small>}
                </span>
              </button>
              <button type="button" aria-label={`Edit ${space.name}`} title="Edit space"
                onClick={() => edit(space)}><Pencil size={15} aria-hidden="true" /></button>
              <div className="space-tools">
                {calendar && <a download="exam.ics" aria-label={`Download ${space.name} exam calendar event`}
                  href={`data:text/calendar;charset=utf-8,${encodeURIComponent(calendar)}`}>Calendar (.ics)</a>}
                <button type="button" aria-label={`${pin} ${space.name}`}
                  onClick={() => commit({ ...space, pinned: !space.pinned })}>{pin}</button>
                <button type="button" aria-label={`Duplicate ${space.name}`}
                  onClick={() => duplicate(space)}>Duplicate</button>
                <button type="button" aria-label={`Back up ${space.name}`}
                  disabled={working || !ids.length || ids.length !== space.ids.length || ids.length > 100}
                  onClick={() => transfer(space)}>Back up</button>
                <button type="button" aria-label={`${archive} ${space.name}`}
                  onClick={() => toggleArchive(space)}>{archive}</button>
              </div>
            </li>
          );
        })}
      </ul>
      {draft && <WorkspaceDialog label={draft.id ? 'Edit space' : 'New space'} onClose={closeEditor}>
        <form className="workspace-dialog-panel study-form" onSubmit={save}>
          <h2>{deleting ? `Delete ${draft.name}?` : draft.id ? 'Edit space' : 'New space'}</h2>
          {deleting ? <p>This removes the space and its chat from this browser. Your materials stay in the library.</p> : <>
            <p>Spaces are saved for your account in this browser.</p>
            <label>Space name<input maxLength={60} value={draft.name} placeholder="e.g. Organic chemistry"
              onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
            <label>Folder<input maxLength={60} value={draft.folder ?? ''} placeholder="Optional"
              onChange={event => setDraft({ ...draft, folder: event.target.value })} /></label>
            <label>Study goal<input maxLength={240} value={draft.goal ?? ''} placeholder="What do you want to understand?"
              onChange={event => setDraft({ ...draft, goal: event.target.value })} /></label>
            <label>Exam date<input type="date" max="9999-12-31" value={draft.examDate ?? ''}
              onChange={event => setDraft({ ...draft, examDate: event.target.value })} /></label>
            <fieldset>
              <legend>Materials · {selectedCount} selected</legend>
              {selectedCount < draft.ids.length && <p>Unavailable materials stay saved in this space.</p>}
              <div className="study-space-files">
                {files.map(file => (
                  <label key={file.id}>
                    <input type="checkbox" disabled={!available.has(file.id)} checked={draft.ids.includes(file.id)}
                      onChange={event => setDraft({ ...draft, ids: event.target.checked
                        ? [...draft.ids, file.id] : draft.ids.filter(id => id !== file.id) })} />
                    {file.name}{!available.has(file.id) && ' (unavailable)'}
                  </label>
                ))}
              </div>
            </fieldset>
          </>}
          {error && <p role="alert">{error}</p>}
          <div className="study-actions">
            {draft.id && !deleting && <button type="button" className="text-error" onClick={() => setDeleting(true)}>Delete space</button>}
            <button type="button" onClick={closeEditor}>Cancel</button>
            <button type="submit" disabled={!deleting && (!draft.name.trim() || !selectedCount)}>
              {deleting ? 'Confirm deletion' : 'Save space'}
            </button>
          </div>
        </form>
      </WorkspaceDialog>}
    </section>
  );
}
