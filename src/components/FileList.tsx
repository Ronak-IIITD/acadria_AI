import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, ArrowUpDown, ChevronDown, Layers, ListChecks, AlignLeft, Lightbulb, BookOpen, Trash2 } from 'lucide-react';
import type { StudyFile } from '../types';
import { canStudy, documentNotice } from '../lib/documentStatus';
import FileIcon from './FileIcon';

interface FileListProps {
  files: StudyFile[];
  selectedFileIds: Set<string>;
  onToggleFile: (fileId: string) => void;
  onSelectAll: () => void;
  onDelete: (fileId: string) => void;
  onView?: (file: StudyFile) => void;
  flashcardCounts?: Record<string, number>;
  onGenerateFlashcards?: (file: StudyFile) => void;
  onStudyFlashcards?: (file: StudyFile) => void;
  onGenerateQuiz?: (file: StudyFile) => void;
  onGenerateSummary?: (file: StudyFile) => void;
  onGenerateKeyTakeaways?: (file: StudyFile) => void;
}

const formatBytes = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const FileList: React.FC<FileListProps> = ({
  files, selectedFileIds, onToggleFile, onSelectAll, onDelete, onView, flashcardCounts = {},
  onGenerateFlashcards, onStudyFlashcards, onGenerateQuiz, onGenerateSummary, onGenerateKeyTakeaways,
}) => {
  const available = files.filter(canStudy);
  const allSelected = available.length > 0 && available.every(file => selectedFileIds.has(file.id));
  const [fileToDelete, setFileToDelete] = useState<StudyFile | null>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [sortKey, setSortKey] = useState<'name' | 'size' | 'type'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const processedFiles = useMemo(() => files
    .filter(file => file.name.toLowerCase().includes(filterQuery.toLowerCase()))
    .sort((a, b) => {
      const comparison = sortKey === 'size' ? a.size - b.size : a[sortKey].localeCompare(b[sortKey]);
      return sortOrder === 'asc' ? comparison : -comparison;
    }), [files, filterQuery, sortKey, sortOrder]);

  useEffect(() => {
    if (!fileToDelete) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const dialog = deleteDialogRef.current!;
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [fileToDelete]);

  if (!files.length) return <div className="workspace-library-empty">
    <BookOpen size={28} aria-hidden="true" /><p>Your library starts here.</p><span>Add a source above to begin.</span>
  </div>;

  return (
    <div className="workspace-file-list">
      <div className="workspace-library-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={filterQuery} onChange={event => setFilterQuery(event.target.value)}
          placeholder="Search" aria-label="Search documents" />
      </div>
      <div className="source-heading">Sources</div>
      <div className="workspace-library-selection">
        <button disabled={!available.length} onClick={onSelectAll} aria-pressed={allSelected}>
          <span className="workspace-selection-check">{allSelected && <Check size={12} aria-hidden="true" />}</span>
          {allSelected ? 'All sources selected' : 'Select all sources'}
        </button>
        <span>{available.filter(file => selectedFileIds.has(file.id)).length}/{available.length}</span>
      </div>
      <details className="workspace-library-sort">
        <summary><ArrowUpDown size={13} aria-hidden="true" /> Sort by {sortKey}<ChevronDown size={12} aria-hidden="true" /></summary>
        <div>{(['name', 'size', 'type'] as const).map(key => (
          <button key={key} aria-label={`Sort by ${key}`} aria-pressed={sortKey === key} onClick={() => {
            if (key === sortKey) setSortOrder(order => order === 'asc' ? 'desc' : 'asc');
            else { setSortKey(key); setSortOrder('asc'); }
          }}>{key}{sortKey === key ? (sortOrder === 'asc' ? ' ↑' : ' ↓') : ''}</button>
        ))}</div>
      </details>
      {processedFiles.length ? <ul className="workspace-library-items">
        {processedFiles.map(file => (
          <li key={file.id} className={`workspace-source-item ${selectedFileIds.has(file.id) ? 'is-selected' : ''}`}>
            <div className="workspace-source-row">
              <button disabled={!canStudy(file)} onClick={() => onToggleFile(file.id)} className="workspace-source-check"
                aria-label={selectedFileIds.has(file.id) ? 'Deselect source' : 'Select source'}
                aria-pressed={selectedFileIds.has(file.id)}>
                <span>{selectedFileIds.has(file.id) && <Check size={12} aria-hidden="true" />}</span>
              </button>
              <span className="workspace-source-icon"><FileIcon type={file.type} className="h-5 w-5" /></span>
              <div className="workspace-source-name">
                {onView && canStudy(file) ? <button onClick={() => onView(file)} aria-label={`View ${file.name}`} title={file.name}>{file.name}</button> : <strong>{file.name}</strong>}
                <span>{file.type} <span aria-hidden="true">/</span> {formatBytes(file.size)}</span>
              </div>
            </div>
            {documentNotice(file) && <p className="px-2 py-1 text-xs" role="status">{documentNotice(file)}</p>}
            <details className="workspace-source-tools">
              <summary title="Study tools"><span className="sr-only">Study tools for {file.name}</span><ChevronDown size={14} aria-hidden="true" /></summary>
              <div className="workspace-file-actions">
                {canStudy(file) && onGenerateFlashcards && <button onClick={() => onGenerateFlashcards(file)} aria-label={`Generate flashcards for ${file.name}`}><Layers size={15} />Cards</button>}
                {canStudy(file) && onGenerateQuiz && <button onClick={() => onGenerateQuiz(file)} aria-label={`Generate quiz for ${file.name}`}><ListChecks size={15} />Quiz</button>}
                {canStudy(file) && onGenerateSummary && <button onClick={() => onGenerateSummary(file)} aria-label={`Generate summary for ${file.name}`}><AlignLeft size={15} />Summary</button>}
                {canStudy(file) && onGenerateKeyTakeaways && <button onClick={() => onGenerateKeyTakeaways(file)} aria-label={`Generate key takeaways for ${file.name}`}><Lightbulb size={15} />Takeaways</button>}
                {canStudy(file) && onStudyFlashcards && flashcardCounts[file.id] > 0 && <button onClick={() => onStudyFlashcards(file)} aria-label={`Study flashcards for ${file.name}`}><BookOpen size={15} />Study cards</button>}
                <button onClick={() => setFileToDelete(file)} aria-label={`Delete ${file.name}`}><Trash2 size={15} />Delete</button>
              </div>
            </details>
          </li>
        ))}
      </ul> : <p className="workspace-library-no-results">No sources match “{filterQuery}”.</p>}
      {fileToDelete && createPortal(
        <dialog ref={deleteDialogRef} className="workspace-delete-dialog" aria-labelledby="delete-source-heading"
          onCancel={event => { event.preventDefault(); setFileToDelete(null); }}
          onKeyDown={event => {
            if (event.key !== 'Tab') return;
            const [cancel, confirm] = event.currentTarget.querySelectorAll('button');
            if (event.shiftKey && document.activeElement === cancel) { event.preventDefault(); confirm.focus(); }
            else if (!event.shiftKey && document.activeElement === confirm) { event.preventDefault(); cancel.focus(); }
          }}
          onClick={event => { if (event.target === event.currentTarget) setFileToDelete(null); }}>
          <div className="workspace-dialog-panel max-w-sm w-full p-6" style={{ background: 'var(--color-bg-elevated)' }} onClick={event => event.stopPropagation()}>
            <h3 id="delete-source-heading" className="text-lg font-semibold mb-3">Delete source?</h3>
            <p>Permanently delete <strong>{fileToDelete.name}</strong>? This cannot be undone.</p>
            <p className="mb-6 mt-2 text-sm">Saved Studio items, their excerpts and existing access codes remain. Delete those items or revoke sharing in Studio.</p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setFileToDelete(null)} className="button-ghost px-4 py-2">Cancel</button>
              <button onClick={() => { onDelete(fileToDelete.id); setFileToDelete(null); }} className="workspace-delete-confirm rounded-lg px-4 py-2">Delete</button>
            </div>
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  );
};

export default FileList;
