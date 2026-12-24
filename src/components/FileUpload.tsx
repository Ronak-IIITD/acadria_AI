import React, { useId, useState } from 'react';
import type { StudyFile } from '../types';
import UploadIcon from './icons/UploadIcon';
import WorkspaceDialog from './WorkspaceDialog';
import MediaTranscription from './MediaTranscription';
import GoogleDriveImport from './GoogleDriveImport';
import OneDriveImport from './OneDriveImport';
import { tableToText } from '../services/tableIngestion';
import { captionsToText } from '../services/transcript';
import { importWebPage, uploadDocumentsToBackend, type UploadResult } from '../services/uploadService';

interface FileUploadProps {
  onFilesAdded: (files: StudyFile[]) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  label?: string;
}

interface UploadRow {
  name: string;
  status: 'Queued' | 'Uploading' | 'Indexing' | 'Ready' | 'Partial' | 'Failed' | 'Unconfirmed' | 'Not sent';
  error?: string;
  preview?: string;
}

interface PendingFile {
  file: File;
  index: number;
}

const EXTENSIONS = ['pdf', 'txt', 'docx', 'md', 'rtf', 'pptx', 'png', 'jpg', 'jpeg', 'csv', 'tsv', 'srt', 'vtt'];
const PRIVACY_NOTICE = 'Chat and study tools use server-side OpenRouter free models. Your questions and selected source text are sent to OpenRouter for processing.';
const MAX_BATCH_BYTES = 50 * 1024 * 1024;

export function textName(title: string) {
  return title.trim().replace(/\.txt$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-')
    .replace(/^[.\s-]+|[.\s]+$/g, '');
}

function preview(text: string) {
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function toStudyFile(file: Pick<File, 'name' | 'size'>, uploaded: UploadResult): Promise<StudyFile> {
  if (!uploaded?.document_id || (uploaded.status !== 'success' && uploaded.document_status !== 'failed')) {
    throw new Error(uploaded?.error || 'Document could not be indexed. Please try again.');
  }
  // Web snapshots and large originals load through the authenticated reader on demand.
  const content = file instanceof File && file.size <= 256 * 1024 ? await fileToBase64(file).catch(() => '') : '';
  return {
    id: uploaded.document_id, name: file.name,
    type: file.name.split('.').pop()!.toUpperCase() as StudyFile['type'],
    status: uploaded.document_status ?? 'ready', coverage: uploaded.coverage,
    error: uploaded.error, sourceVersion: uploaded.source_version,
    size: file.size, content, createdAt: new Date().toISOString(),
  };
}

function resultRow(file: StudyFile): UploadRow {
  const status = file.status === 'ready' ? 'Ready' : file.status === 'partial' ? 'Partial'
    : file.status === 'failed' ? 'Failed' : 'Indexing';
  return { name: file.name, status, error: file.error || (status === 'Failed' ? 'Indexing failed.' : undefined) };
}

function batches(files: PendingFile[]): PendingFile[][] {
  const result: PendingFile[][] = [];
  let size = 0;
  for (const item of files) {
    if (!result.length || result[result.length - 1].length >= 10 || size + item.file.size > MAX_BATCH_BYTES) {
      result.push([]);
      size = 0;
    }
    result[result.length - 1].push(item);
    size += item.file.size;
  }
  return result;
}

export async function addTextSource(name: string, text: string) {
  const original = new File([text], `${name}.txt`, { type: 'text/plain' });
  const { documents } = await uploadDocumentsToBackend([original]);
  return toStudyFile(original, documents[0]);
}

interface SourceDialogProps {
  onClose: () => void;
  onAdded: (file: StudyFile) => void;
}

function validPageUrl(value: string) {
  if (!/^https:\/\/[^/]/i.test(value) || /[\\?#\s]/.test(value) || value.split('/')[2].includes('@')) return false;
  try {
    const url = new URL(value);
    return !url.port && url.hostname.includes('.') && !url.hostname.endsWith('.localhost');
  } catch {
    return false;
  }
}

function WebPage({ onClose, onAdded }: SourceDialogProps) {
  const id = useId();
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const invalid = !!error && !validPageUrl(url.trim());

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const value = url.trim();
    if (!validPageUrl(value)) {
      setError('Enter a direct public HTTPS URL on port 443 without credentials, a query string or a fragment.');
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    setError('');
    setSaving(true);
    try {
      const doc = await importWebPage(value);
      onAdded(await toStudyFile({ name: doc.filename, size: doc.size }, doc));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import unconfirmed. Check your materials before trying again.');
      setSaving(false);
    }
  }

  return (
    <WorkspaceDialog label="Web page" onClose={() => { if (!saving) onClose(); }}>
      <form className="workspace-dialog-panel study-form" noValidate onSubmit={submit}>
        <h2>Web page</h2>
        <p>Save a text snapshot of a public page. We accept UTF-8 HTML or plain text up to 1 MiB and 100,000 text characters. We skip JavaScript and media.</p>
        <label>Public HTTPS URL
          <input type="url" required autoComplete="off" spellCheck={false} placeholder="https://example.org/article"
            value={url} readOnly={saving} onChange={event => { setUrl(event.target.value); setError(''); }}
            aria-invalid={invalid} aria-describedby={error ? `${id}-error ${id}` : id} />
        </label>
        <p id={id}>Use the standard HTTPS port (443). No credentials, query strings, fragments or redirects.</p>
        <p>The site receives a request from our server. We save the URL and retrieval time (UTC) with the text.</p>
        <p className="text-xs text-secondary">{PRIVACY_NOTICE}</p>
        {error && <p id={`${id}-error`} role="alert">{error}</p>}
        <div className="study-actions">
          <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={saving} aria-live="polite">{saving ? 'Importing…' : 'Import page'}</button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

function PasteNotes({ onClose, onAdded }: SourceDialogProps) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const name = textName(title);
  const valid = Boolean(name && notes.trim() && notes.length <= 100_000 && !notes.includes('\0'));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      onAdded(await addTextSource(name, notes));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add notes. Try again.');
      setSaving(false);
    }
  };

  return (
    <WorkspaceDialog label="Paste text" onClose={() => { if (!saving) onClose(); }}>
      <form className="workspace-dialog-panel study-form" onSubmit={submit}>
        <h2>Paste text</h2>
        <p>Save up to 100,000 characters as a text file.</p>
        <p className="text-xs text-secondary">{PRIVACY_NOTICE}</p>
        <label>Title<input value={title} onChange={event => setTitle(event.target.value)}
          disabled={saving} maxLength={60} placeholder="e.g. Optics lecture" /></label>
        <label>Notes<textarea value={notes} onChange={event => setNotes(event.target.value)}
          disabled={saving} rows={6} placeholder="Paste or type your notes here" /></label>
        {title.trim() && !name && <p role="alert">Enter a title before the .txt extension.</p>}
        {notes.length > 100_000 && <p role="alert">Shorten your notes to 100,000 characters or upload a file.</p>}
        {notes.includes('\0') && <p role="alert">Remove binary data from your notes.</p>}
        {valid && <section aria-label="Text preview" className="min-w-0 break-words">
          <strong>Preview: {name}.txt</strong>
          <p className="whitespace-pre-wrap max-h-28 overflow-auto">{preview(notes)}</p>
        </section>}
        {error && <p role="alert">{error}</p>}
        <div className="study-actions">
          <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={!valid || saving}>{saving ? 'Uploading…' : 'Add notes'}</button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

const FileUpload: React.FC<FileUploadProps> = ({ onFilesAdded, inputRef, label = 'Add sources' }) => {
  const inputId = useId();
  const [dialog, setDialog] = useState<'paste' | 'web' | null>(null);
  const SourceDialog = dialog === 'web' ? WebPage : PasteNotes;
  const [busy, setBusy] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [confirmation, setConfirmation] = useState<PendingFile[] | null>(null);
  const [controller, setController] = useState<AbortController>();
  const [remaining, setRemaining] = useState<PendingFile[]>([]);
  React.useEffect(() => () => controller?.abort(), [controller]);

  async function upload(files: PendingFile[]) {
    const job = new AbortController();
    setController(job);
    setRemaining([]);
    setBusy(true);
    setConfirmation(null);
    const processed: StudyFile[] = [];
    const update = (index: number, row: UploadRow) =>
      setRows(current => current.map((item, i) => i === index ? row : item));
    try {
      for (const batch of batches(files)) {
        if (job.signal.aborted) {
          const unsent = files.slice(files.indexOf(batch[0]));
          setRemaining(unsent);
          for (const { file, index } of unsent) update(index, { name: file.name, status: 'Not sent' });
          break;
        }
        for (const { file, index } of batch) update(index, { name: file.name, status: 'Uploading' });
        let documents: UploadResult[];
        try {
          ({ documents } = await uploadDocumentsToBackend(batch.map(item => item.file), undefined, job.signal));
        } catch (cause) {
          if (job.signal.aborted) {
            for (const { file, index } of batch) update(index, { name: file.name, status: 'Unconfirmed' });
            continue;
          }
          const error = cause instanceof Error ? cause.message : 'Upload failed. Try again.';
          for (const { file, index } of batch) update(index, { name: file.name, status: 'Failed', error });
          continue;
        }
        for (const [position, { file, index }] of batch.entries()) {
          try {
            const source = await toStudyFile(file, documents[position]);
            processed.push(source);
            update(index, resultRow(source));
          } catch (cause) {
            const error = cause instanceof Error ? cause.message : 'File could not be read.';
            update(index, { name: file.name, status: 'Failed', error });
          }
        }
      }
      if (processed.length) onFilesAdded(processed);
    } finally {
      setController(undefined);
      setBusy(false);
    }
  }

  async function processFiles(list: FileList | File[] | null) {
    if (!list?.length || busy || confirmation || dialog) return;
    setRemaining([]);
    setBusy(true);
    setRows([]);
    const pending: PendingFile[] = [];
    const results: UploadRow[] = [];
    // Copy the FileList before resetting the picker. Keep duplicate names positional.
    for (const [index, original] of Array.from(list).entries()) {
      try {
        const extension = original.name.slice(original.name.lastIndexOf('.') + 1).toLowerCase();
        if (original.name.lastIndexOf('.') < 1 || !EXTENSIONS.includes(extension)) {
          throw new Error('Unsupported file type. Choose a listed format.');
        }
        if (!original.size) throw new Error('This file is empty.');
        if (original.size > MAX_BATCH_BYTES) throw new Error('Split this file into parts of 50 MB or less.');
        let file = original;
        let excerpt: string | undefined;
        const captions = extension === 'srt' || extension === 'vtt';
        if (captions || extension === 'csv' || extension === 'tsv') {
          const text = captions ? await captionsToText(original) : await tableToText(original);
          const name = textName(original.name.slice(0, -4)) || (captions ? 'Lecture' : 'Table');
          file = new File([text], `${name}${captions ? '.transcript' : ''}.txt`, { type: 'text/plain' });
          excerpt = preview(text);
        }
        pending.push({ file, index });
        results.push({ name: file.name, status: 'Queued', preview: excerpt });
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : 'Could not read the file. Try again.';
        results.push({ name: original.name, status: 'Failed', error });
      }
    }
    setRows(results);
    if (results.some(row => row.preview)) setConfirmation(pending);
    else if (pending.length) return upload(pending);
    setBusy(false);
  }

  function clearResults() {
    setRemaining([]);
    setConfirmation(null);
    setRows([]);
  }

  const results = <ul className="space-y-3 text-left min-w-0">
    {rows.map((row, index) => (
      <li key={index} className="text-sm min-w-0 break-words">
        <div className="flex items-start gap-2 justify-between">
          <span className="min-w-0 font-medium text-primary">{row.name}</span>
          <span className={`text-xs font-semibold shrink-0 ${row.error ? 'text-error' : 'text-secondary'}`}>
            {row.status}
          </span>
        </div>
        {row.preview && confirmation && <p className="whitespace-pre-wrap max-h-36 overflow-auto">{row.preview}</p>}
        {row.error && <p className="text-xs text-error mt-1">{row.error}</p>}
      </li>
    ))}
  </ul>;

  return (
    <div className="workspace-upload">
      <div
        onDrop={event => {
          event.preventDefault();
          event.stopPropagation();
          setIsDragOver(false);
          void processFiles(event.dataTransfer.files);
        }}
        onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
        onDragEnter={event => { event.preventDefault(); event.stopPropagation(); if (!busy) setIsDragOver(true); }}
        onDragLeave={event => { event.preventDefault(); event.stopPropagation(); setIsDragOver(false); }}
        className={`relative border-2 border-dashed rounded-lg text-center group p-6 ${
          isDragOver ? 'border-solid border-accent bg-selected' : 'border-control'
        }`}
      >
        <UploadIcon className="mx-auto h-10 w-10 text-secondary" />
        <label htmlFor={inputId} className="workspace-upload-label mt-2 block text-sm font-semibold text-accent cursor-pointer">
          <span>{isDragOver ? 'Release to upload files!' : label}</span>
          <input id={inputId} ref={inputRef} name="file-upload" type="file" className="sr-only" multiple
            onChange={event => { void processFiles(event.target.files); event.target.value = ''; }}
            disabled={busy || !!confirmation} accept={EXTENSIONS.map(ext => `.${ext}`).join(',')} />
        </label>
        <div className="workspace-source-actions flex flex-wrap justify-center">
          <button type="button" className="workspace-paste" disabled={busy} onClick={() => setDialog('paste')}>Paste text</button>
          <button type="button" className="workspace-paste" disabled={busy} onClick={() => setDialog('web')}>Web page</button>
          <MediaTranscription disabled={busy || !!confirmation} onCaptions={file => void processFiles([file])} />
        </div>
        <p className="text-xs text-secondary mt-1">Drop files here or upload from your computer or phone.</p>
        <p className="workspace-upload-formats">PDF, TXT, DOCX, MD, RTF, PPTX, PNG, JPG. Convert CSV, TSV, SRT or VTT to text.</p>
        <p className="workspace-upload-notice text-xs text-secondary mt-2">{PRIVACY_NOTICE}</p>
      </div>

      <details className="workspace-cloud">
        <summary>Import from Google Drive or OneDrive</summary>
        <div className="flex flex-wrap gap-2">
          <GoogleDriveImport disabled={busy || !!confirmation || !!dialog} onFiles={processFiles} />
          <OneDriveImport disabled={busy || !!confirmation || !!dialog} onFiles={processFiles} />
        </div>
      </details>

      {dialog && <SourceDialog onAdded={file => {
        setRows(current => remaining.length || current.some(row => row.status === 'Unconfirmed')
          ? [...current, resultRow(file)] : [resultRow(file)]);
        onFilesAdded([file]);
      }} onClose={() => setDialog(null)} />}
      {confirmation ? (
        <WorkspaceDialog label="Convert to text" onClose={clearResults}>
          <form className="workspace-dialog-panel study-form" onSubmit={event => {
            event.preventDefault();
            void upload(confirmation);
          }}>
            <h2>Convert to text</h2>
            <p>Review the previews below. Tables use the first row as column names. Captions keep the start time and text. Only these text copies and other queued files will be uploaded.</p>
            {results}
            <p>{PRIVACY_NOTICE}</p>
            <div className="study-actions">
              <button type="button" onClick={clearResults}>Cancel</button>
              <button type="submit">Convert and upload</button>
            </div>
          </form>
        </WorkspaceDialog>
      ) : (busy || rows.length > 0) && (
        <div role="status" className="mt-3 min-w-0">
          <h3 className="text-sm font-semibold text-primary mb-3">
            {busy ? rows.length ? 'Uploading files…' : 'Checking files…' : 'Upload results'}
          </h3>
          {controller && <button type="button" className="workspace-paste" onClick={() => controller.abort()}>Stop upload</button>}
          {rows.some(row => row.status === 'Unconfirmed') && <p>Unconfirmed files may still finish on the server. Reload your materials before uploading them again.</p>}
          {results}
          {!busy && !!remaining.length && <button type="button" className="workspace-paste"
            onClick={() => upload(remaining)}>Send remaining ({remaining.length})</button>}
          {!busy && <button type="button" className="workspace-paste" onClick={clearResults}>Dismiss results</button>}
        </div>
      )}
    </div>
  );
};

export default FileUpload;
