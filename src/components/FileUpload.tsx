import React, { useCallback, useState, useEffect, useId } from 'react';
import type { StudyFile } from '../types';
import UploadIcon from './icons/UploadIcon';
import WorkspaceDialog from './WorkspaceDialog';
import { uploadDocumentsToBackend, type UploadResult } from '../services/uploadService';
import { CheckCircle, XCircle, Loader2, FileText } from 'lucide-react';

interface FileUploadProps {
  onFilesAdded: (files: StudyFile[]) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  label?: string;
}

interface UploadingFile {
  id: string;
  name: string;
  progress: number; // 0-100, or -1 for error
  status: 'pending' | 'processing' | 'completed' | 'error';
  errorMessage?: string;
  documentStatus?: StudyFile['status'];
}

const SUPPORTED_EXTENSIONS = ['pdf', 'txt', 'docx', 'md', 'rtf', 'pptx'];

const getFileType = (fileName: string): StudyFile['type'] => {
    const extension = fileName.split('.').pop()?.toLowerCase();
    if (extension === 'pdf') return 'PDF';
    if (extension === 'docx') return 'DOCX';
    if (extension === 'pptx') return 'PPTX';
    if (extension === 'md') return 'MD';
    if (extension === 'rtf') return 'RTF';
    return 'TXT';
};

const isFileTypeSupported = (fileName: string): boolean => {
    const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
    return SUPPORTED_EXTENSIONS.includes(extension);
}

const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => {
            const result = reader.result as string;
            resolve(result.split(',')[1]);
        };
        reader.onerror = error => reject(error);
    });
};

const PRIVACY_NOTICE = 'Google may process uploaded text for indexing. Gemini or OpenRouter may process it for study tools. Chat sends your question and excerpts to the selected provider.';

async function toStudyFile(file: File, uploaded: UploadResult): Promise<StudyFile> {
  if (!uploaded?.document_id || (uploaded.status !== 'success' && uploaded.document_status !== 'failed')) {
    throw new Error(uploaded?.error || 'Document could not be indexed. Please try again.');
  }
  // Large originals are loaded through the authenticated reader on demand.
  const content = file.size <= 256 * 1024 ? await fileToBase64(file).catch(() => '') : '';
  return {
    id: uploaded.document_id, name: file.name, type: getFileType(file.name),
    status: uploaded.document_status ?? 'ready', coverage: uploaded.coverage,
    error: uploaded.error, sourceVersion: uploaded.source_version,
    size: file.size, content, createdAt: new Date().toISOString(),
  };
}

function batches(files: File[]): File[][] {
  const result: File[][] = [];
  let size = 0;
  for (const file of files) {
    if (!result.length || result[result.length - 1].length >= 10 || size + file.size > 50 * 1024 * 1024) {
      result.push([]);
      size = 0;
    }
    result[result.length - 1].push(file);
    size += file.size;
  }
  return result;
}

function PasteNotes({ onClose, onFilesAdded }: Pick<FileUploadProps, 'onFilesAdded'> & { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const name = title.trim().replace(/\.txt$/i, '').replace(/[\\/:*?"<>|]/g, '-').trim();
  const valid = Boolean(name && notes.trim() && notes.length <= 100000);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      const original = new File([notes], `${name}.txt`, { type: 'text/plain' });
      const { documents } = await uploadDocumentsToBackend([original]);
      const file = await toStudyFile(original, documents[0]);
      onFilesAdded([file]);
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
        <p>Save your notes as a text file you can read, chat with, and study.</p>
        <p className="text-xs text-secondary">{PRIVACY_NOTICE}</p>
        <label>Title<input value={title} onChange={event => setTitle(event.target.value)}
          disabled={saving} maxLength={60} placeholder="e.g. Optics lecture" /></label>
        <label>Notes<textarea value={notes} onChange={event => setNotes(event.target.value)}
          disabled={saving} rows={8} placeholder="Paste or type your notes here" /></label>
        {notes.length > 100000 && <p role="alert">Shorten your notes to 100,000 characters or upload a file.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="study-actions">
          <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={!valid || saving}>{saving ? 'Indexing…' : 'Add notes'}</button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

const FileUpload: React.FC<FileUploadProps> = ({ onFilesAdded, inputRef, label = 'Add sources' }) => {
  const [pasting, setPasting] = useState(false);
  const inputId=useId();
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState<UploadingFile[]>([]);
  const [rejectedFiles, setRejectedFiles] = useState<{ name: string }[]>([]);

  // Auto-clear rejection message after a few seconds
  useEffect(() => {
    if (rejectedFiles.length > 0) {
      const timer = setTimeout(() => setRejectedFiles([]), 7000);
      return () => clearTimeout(timer);
    }
  }, [rejectedFiles]);

  useEffect(() => {
    if (!isUploading || !uploadingFiles.length || !uploadingFiles.every(file => file.progress === 100 || file.progress === -1)) return;
    const timer = window.setTimeout(() => {
      setUploadingFiles(files => files.filter(file => file.status === 'error'));
      setIsUploading(false);
    }, uploadingFiles.some(file => file.status === 'completed') ? 1000 : 0);
    return () => window.clearTimeout(timer);
  }, [isUploading, uploadingFiles]);

  useEffect(() => {
    if (isUploading || !uploadingFiles.some(file => file.status === 'error')) return;
    const timer = window.setTimeout(() => setUploadingFiles([]), 7000);
    return () => window.clearTimeout(timer);
  }, [isUploading, uploadingFiles]);

  const processFiles = useCallback(async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    // When a new upload starts, clear any previous error messages to avoid UI clutter.
    setRejectedFiles([]);

    const allFiles = Array.from(fileList);
    const validFiles: File[] = [];
    const invalidFiles: { name: string }[] = [];

    for (const file of allFiles) {
        if (isFileTypeSupported(file.name)) {
            validFiles.push(file);
        } else {
            invalidFiles.push({ name: file.name });
        }
    }

    if (invalidFiles.length > 0) {
        setRejectedFiles(invalidFiles);
    }

    if (validFiles.length === 0) {
        // If the new selection has no valid files, ensure any old processing errors
        // that might be visible are also cleared.
        setUploadingFiles([]);
        return; // No valid files to process
    }

    setIsUploading(true);

    const initialUploadState: UploadingFile[] = validFiles.map(file => ({
      id: `${file.name}-${Date.now()}-${Math.random()}`,
      name: file.name,
      progress: 0,
      status: 'pending',
    }));
    setUploadingFiles(initialUploadState);

    const processedFiles: StudyFile[] = [];

    // Preserve positional results, including files with duplicate names.
    let index = 0;
    const update = (position: number, patch: Partial<UploadingFile>) =>
      setUploadingFiles(files => files.map((file, i) => i === position ? { ...file, ...patch } : file));
    for (const batch of batches(validFiles)) {
      batch.forEach((_, i) => update(index + i, { progress: 50, status: 'processing' }));
      let documents: UploadResult[];
      try {
        ({ documents } = await uploadDocumentsToBackend(batch));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Upload failed. Try again.';
        batch.forEach(() => update(index++, { progress: -1, status: 'error', errorMessage: message }));
        continue;
      }
      for (const [i, original] of batch.entries()) {
        try {
          const file = await toStudyFile(original, documents[i]);
          processedFiles.push(file);
          update(index, file.status === 'failed'
            ? { progress: -1, status: 'error', errorMessage: file.error ?? 'Indexing failed.' }
            : { progress: 100, status: 'completed', documentStatus: file.status });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'File could not be read.';
          update(index, { progress: -1, status: 'error', errorMessage: message });
        }
        index++;
      }
    }

    if (processedFiles.length > 0) {
      onFilesAdded(processedFiles);
    }
  }, [onFilesAdded]);
  
  const handleFileChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    processFiles(event.target.files);
    event.target.value = '';
  }, [processFiles]);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const handleDragEnter = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isUploading) {
      setIsDragOver(true);
    }
  }, [isUploading]);

  const handleDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    if (isUploading) return;
    processFiles(event.dataTransfer.files);
  }, [processFiles, isUploading]);

  return (
    <div className="workspace-upload">
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        className={`relative border-2 border-dashed rounded-lg text-center transition-all duration-300 ease-in-out group ${
          isUploading
            ? 'p-4 border-control '
            : isDragOver 
              ? 'p-6 border-solid border-accent bg-selected scale-105 shadow-xl'
              : 'p-6 border-control  hover:border-control '
        }`}
      >
        {isUploading || uploadingFiles.length > 0 ? (
          <div className="w-full" role="status" aria-live="polite">
              <h3 className="text-sm font-semibold text-primary  mb-3 text-left">
                  {isUploading ? "Processing files..." : "Upload results"}
              </h3>
              <ul className="space-y-3">
                  {uploadingFiles.map(file => (
                      <li key={file.id} className="animate-fade-in">
                          <div className="flex items-center gap-3">
                              {/* Status Icon */}
                              <div className="flex-shrink-0">
                                  {file.status === 'completed' && (
                                      <CheckCircle className="w-5 h-5 text-success" />
                                  )}
                                  {file.status === 'error' && (
                                      <XCircle className="w-5 h-5 text-error" />
                                  )}
                                  {(file.status === 'pending' || file.status === 'processing') && (
                                      <Loader2 className="w-5 h-5 text-accent animate-spin" />
                                  )}
                              </div>
                              
                              {/* File Info */}
                              <div className="flex-1 min-w-0">
                                  <div className="flex justify-between items-center mb-1">
                                      <span className="text-sm text-primary  font-medium truncate pr-2" title={file.name}>
                                          {file.name}
                                      </span>
                                      <span className={`text-xs font-semibold flex-shrink-0 ${
                                          file.status === 'error' ? 'text-error' :
                                          file.status === 'completed' ? 'text-success' : 'text-secondary'
                                      }`}>
                                          {file.status === 'error' ? 'Failed' : 
                                           file.status === 'completed' ? (
                                             file.documentStatus === 'partial' ? 'Partial' :
                                             file.documentStatus === 'ready' ? 'Ready' : 'Indexing'
                                           ) :
                                           `${file.progress}%`}
                                      </span>
                                  </div>
                                  <div className="w-full bg-control  rounded-full h-1.5 overflow-hidden">
                                      <div
                                          className={`h-1.5 rounded-full transition-all duration-500 ease-out ${
                                              file.status === 'error' ? 'bg-error-action' :
                                              file.status === 'completed' ? 'bg-success-action' : 'bg-action'
                                          }`}
                                          style={{ width: `${file.status === 'error' ? 100 : Math.max(0, file.progress)}%` }}
                                      ></div>
                                  </div>
                                  {file.status === 'error' && file.errorMessage && (
                                      <p className="text-xs text-error  mt-1.5 text-left">{file.errorMessage}</p>
                                  )}
                              </div>
                          </div>
                      </li>
                  ))}
              </ul>
              
              {/* Summary */}
              {uploadingFiles.every(f => f.status !== 'pending' && f.status !== 'processing') && (
                  <div className="mt-4 pt-3 border-t border-default ">
                      <div className="flex justify-between text-sm">
                          <span className="text-secondary ">
                              {uploadingFiles.filter(f => f.status === 'completed').length} of {uploadingFiles.length} files uploaded
                          </span>
                          {uploadingFiles.some(f => f.status === 'error') && (
                              <span className="text-error font-medium">
                                  {uploadingFiles.filter(f => f.status === 'error').length} failed
                              </span>
                          )}
                      </div>
                  </div>
              )}
          </div>
        ) : (
          <>
              <UploadIcon className={`mx-auto h-10 w-10 transition-colors ${isDragOver ? 'text-accent' : 'text-secondary  group-hover:text-primary '}`} />
              <label
                  htmlFor={inputId}
                  className="workspace-upload-label mt-2 block text-sm font-semibold text-accent  hover:text-accent  cursor-pointer"
              >
                  <span>{isDragOver ? 'Release to upload files!' : label}</span>
                  <input id={inputId} ref={inputRef} name="file-upload" type="file" className="sr-only" multiple onChange={handleFileChange} disabled={isUploading} accept=".pdf,.txt,.docx,.md,.rtf,.pptx" />
              </label>
              <button type="button" className="workspace-paste" onClick={() => setPasting(true)}>Paste text</button>
              <p className="text-xs text-secondary  mt-1">Drop files here, or choose from your device.</p>
              <p className="workspace-upload-formats">PDF, TXT, DOCX, MD, RTF, PPTX</p>
              <p className="text-xs text-secondary mt-2">{PRIVACY_NOTICE}</p>
          </>
        )}
      </div>

      {pasting && <PasteNotes onFilesAdded={onFilesAdded} onClose={() => setPasting(false)} />}
      {rejectedFiles.length > 0 && (
        <div role="alert" className="mt-3 p-3 bg-error-soft  border border-error  rounded-lg text-error  animate-fade-in transition-opacity duration-300">
            <div className="flex items-start">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" /></svg>
                <div>
                    <p className="text-sm font-semibold mb-1">Unsupported file type(s):</p>
                    <ul className="text-xs list-disc pl-5 space-y-0.5">
                        {rejectedFiles.map(file => <li key={file.name} className="truncate" title={file.name}>{file.name}</li>)}
                    </ul>
                    <p className="text-xs mt-2 font-medium">Please upload PDF, TXT, DOCX, MD, RTF, or PPTX files only.</p>
                </div>
            </div>
        </div>
      )}
    </div>
  );
};

export default FileUpload;
