import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import type { StudyFile } from '../types';
import { clearSpaceChatHistory } from '../lib/chatHistory';
import { spacesKey } from '../lib/studyStorage';
import WorkspaceDialog from './WorkspaceDialog';

export interface StudySpace {
  id: string;
  name: string;
  ids: string[];
}

function readSpaces(key: string): StudySpace[] | null {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(data) && data.every(space =>
      typeof space?.id === 'string' && space.id && typeof space.name === 'string' &&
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
  if (!spaces || !current || current.name !== space.name || JSON.stringify(current.ids) !== JSON.stringify(space.ids)) {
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

export default function StudySpaces({ owner, files, onOpen }: {
  owner: string;
  files: StudyFile[];
  onOpen: (space: StudySpace) => void;
}) {
  const key = spacesKey(owner);
  const [spaces, setSpaces] = useState(() => readSpaces(key));
  const [draft, setDraft] = useState<StudySpace | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const available = new Set(files.map(file => file.id));
  const edit = (space: StudySpace) => {
    setDraft(space);
    setDeleting(false);
    setError('');
  };

  if (!spaces) return <p role="alert">Could not read spaces in this browser. Your files are still available.</p>;
  if (!files.length && !spaces.length) return null;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const name = draft.name.trim();
    if (!deleting && spaces.some(space => space.id !== draft.id && space.name.toLowerCase() === name.toLowerCase())) {
      setError('Choose a different name. This space already exists.');
      return;
    }
    if (JSON.stringify(readSpaces(key)) !== JSON.stringify(spaces)) {
      setError('Spaces changed in another tab. Reload before saving.');
      return;
    }
    try {
      const saved = { ...draft, name, id: draft.id || crypto.randomUUID() };
      const next = deleting ? spaces.filter(space => space.id !== draft.id)
        : draft.id ? spaces.map(space => space.id === draft.id ? saved : space) : [saved, ...spaces];
      localStorage.setItem(key, JSON.stringify(next));
      if (deleting) clearSpaceChatHistory(owner, draft.id);
      setSpaces(next);
      setDraft(null);
    } catch {
      setError('Could not save changes. Check browser storage and try again.');
    }
  };

  return (
    <section className="study-spaces" aria-label="Study spaces">
      <div className="study-hub-materials-heading">
        <h2>Study spaces</h2>
        <button type="button" disabled={!files.length} onClick={() => edit({ id: '', name: '', ids: [] })}>
          <Plus size={16} aria-hidden="true" />New space
        </button>
      </div>
      {!spaces.length && <p>Group related materials to study them in one chat.</p>}
      <ul>
        {spaces.map(space => {
          const ids = space.ids.filter(id => available.has(id));
          return (
            <li key={space.id}>
              <button type="button" title={space.name} disabled={!ids.length} onClick={() => onOpen(space)}>
                <span className="space-notebook" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate">{space.name}</span>
                  <small>{ids.length} {ids.length === 1 ? 'source' : 'sources'}</small>
                </span>
              </button>
              <button type="button" aria-label={`Edit ${space.name}`} title="Edit space"
                onClick={() => edit({ ...space, ids })}><Pencil size={15} aria-hidden="true" /></button>
            </li>
          );
        })}
      </ul>
      {draft && <WorkspaceDialog label={draft.id ? 'Edit space' : 'New space'} onClose={() => setDraft(null)}>
        <form className="workspace-dialog-panel study-form" onSubmit={save}>
          <h2>{deleting ? `Delete ${draft.name}?` : draft.id ? 'Edit space' : 'New space'}</h2>
          {deleting ? <p>This removes the space and its chat from this browser. Your materials stay in the library.</p> : <>
            <p>Spaces are saved for your account in this browser.</p>
            <label>Space name<input maxLength={60} value={draft.name} placeholder="e.g. Organic chemistry"
              onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
            <fieldset>
              <legend>Materials · {draft.ids.length} selected</legend>
              <div className="study-space-files">
                {files.map(file => (
                  <label key={file.id}>
                    <input type="checkbox" checked={draft.ids.includes(file.id)}
                      onChange={event => setDraft({ ...draft, ids: event.target.checked
                        ? [...draft.ids, file.id] : draft.ids.filter(id => id !== file.id) })} />
                    {file.name}
                  </label>
                ))}
              </div>
            </fieldset>
          </>}
          {error && <p role="alert">{error}</p>}
          <div className="study-actions">
            {draft.id && !deleting && <button type="button" className="text-error" onClick={() => setDeleting(true)}>Delete space</button>}
            <button type="button" onClick={() => setDraft(null)}>Cancel</button>
            <button type="submit" disabled={!deleting && (!draft.name.trim() || !draft.ids.length)}>
              {deleting ? 'Confirm deletion' : 'Save space'}
            </button>
          </div>
        </form>
      </WorkspaceDialog>}
    </section>
  );
}
