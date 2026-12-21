import { useEffect, useId, useState } from 'react';
import { Search } from 'lucide-react';
import type { StudyFile } from '../types';
import { labels, request, type Item } from '../services/library';
import { spacesKey } from '../lib/studyStorage';
import { readSpaces, type StudySpace } from './StudySpaces';
import WorkspaceDialog from './WorkspaceDialog';

interface CommandPaletteProps {
  files: StudyFile[];
  ownerId?: string;
  onClose: () => void;
  onOpenFile: (file: StudyFile) => void;
  onOpenSpace: (space: StudySpace) => void;
  onOpenStudio: (item: Item) => void;
  onOpenProgress: () => void;
  onFocusStart?: () => void;
  onHome: () => void;
  onShortcuts: () => void;
}

type Result = {
  key: string;
  label: string;
  meta: string;
  search: string;
  run: () => void;
};

export default function CommandPalette({
  files, ownerId, onClose, onOpenFile, onOpenSpace, onOpenStudio, onOpenProgress, onHome, onShortcuts, onFocusStart,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [loadingItems, setLoadingItems] = useState(Boolean(ownerId));
  const [loadError, setLoadError] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const baseId = useId();
  const listId = `${baseId}-results`;

  useEffect(() => {
    if (!ownerId) {
      setLoadingItems(false);
      return;
    }
    const job = new AbortController();
    setLoadingItems(true);
    request<{ items: Item[] }>('library', 'GET', undefined, job.signal)
      .then(result => {
        if (job.signal.aborted) return;
        setItems(result?.items ?? []);
        setLoadError('');
      })
      .catch(error => {
        if (job.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : 'Could not load saved work.');
      })
      .finally(() => {
        if (!job.signal.aborted) setLoadingItems(false);
      });
    return () => job.abort();
  }, [ownerId]);

  const [spaces] = useState(() => ownerId ? readSpaces(spacesKey(ownerId)) : []);

  const allResults: Result[] = [
    { key: 'command:home', label: 'Go to home', meta: 'Command', search: 'home dashboard library', run: onHome },
    { key: 'command:progress', label: 'Open study progress', meta: 'Command', search: 'progress quiz history results', run: onOpenProgress },
    { key: 'command:shortcuts', label: 'Open keyboard shortcuts', meta: 'Command', search: 'keyboard shortcuts help keys', run: onShortcuts },
    ...(onFocusStart ? [{ key: 'command:focus', label: 'Start 25-minute focus timer', meta: 'Command', search: 'pomodoro', run: onFocusStart }] : []),
    ...(spaces ?? []).filter(space => !space.archived).map(space => ({
      key: `space:${space.id}`, label: `Open space: ${space.name}`, meta: 'Space',
      search: `${space.name} ${space.goal ?? ''} ${space.folder ?? ''}`,
      run: () => onOpenSpace(space),
    })),
    ...files.filter(file => file.status !== 'deleted').map(file => ({
      key: `file:${file.id}`, label: `Open source: ${file.name}`, meta: 'Source',
      search: file.name, run: () => onOpenFile(file),
    })),
    ...items.map(item => ({
      key: `item:${item.id}`, label: `${labels[item.kind] ?? item.kind}: ${item.title}`, meta: 'Saved work',
      search: `${item.title} ${item.body} ${labels[item.kind] ?? item.kind}`,
      run: () => onOpenStudio(item),
    })),
  ];

  const needle = query.trim().toLowerCase();
  const results = needle
    ? allResults.filter(result => `${result.label} ${result.meta} ${result.search}`.toLowerCase().includes(needle))
    : allResults;

  const active = results.length ? Math.min(activeIndex, results.length - 1) : -1;
  const activeId = active >= 0 ? `${baseId}-option-${active}` : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId, query]);
  const choose = (result: Result) => {
    result.run();
    onClose();
  };

  return (
    <WorkspaceDialog label="Search and commands" onClose={onClose} dismissOnBackdrop>
      <div className="workspace-dialog-panel command-palette">
        <div className="command-palette-field">
          <Search size={18} aria-hidden="true" />
          <input
            role="combobox"
            aria-label="Search sources, spaces, saved work and commands"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder="Search sources, spaces, saved work and commands"
            value={query}
            onChange={event => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              } else if (event.key === 'ArrowDown' && results.length) {
                event.preventDefault();
                setActiveIndex((active + 1) % results.length);
              } else if (event.key === 'ArrowUp' && results.length) {
                event.preventDefault();
                setActiveIndex((active - 1 + results.length) % results.length);
              } else if (event.key === 'Enter' && active >= 0) {
                event.preventDefault();
                choose(results[active]);
              }
            }}
          />
          <button type="button" aria-label="Close search" onClick={onClose}><kbd>Esc</kbd></button>
        </div>
        {!spaces && <p role="alert">Could not read spaces in this browser.</p>}
        {loadError && <p role="alert">Could not load saved work. {loadError}</p>}
        <ul id={listId} role="listbox" aria-label="Search results" className="command-palette-list">
          {results.map((result, index) => (
            <li
              key={result.key}
              id={`${baseId}-option-${index}`}
              role="option"
              aria-selected={index === active}
              className="command-palette-option"
              onMouseDown={event => event.preventDefault()}
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => choose(result)}
            >
              <span>{result.label}</span>
              <small>{result.meta}</small>
            </li>
          ))}
        </ul>
        {!results.length && !loadingItems && (
          <p className="command-palette-empty">
            No matching results. Try a source name, space, saved item or command.
          </p>
        )}
        <p role="status" aria-live="polite" className="command-palette-status">
          {results.length} result{results.length === 1 ? '' : 's'}{loadingItems ? ' · loading saved work' : ''}
        </p>
      </div>
    </WorkspaceDialog>
  );
}
