import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Highlighter, X } from 'lucide-react';
import type { StudyFile } from '../types';
import { annotationColors } from '../styles/annotationColors';
import { loadReaderData, readerKey, saveReaderData } from '../lib/readerStorage';
import { getDocumentPreview } from '../services/uploadService';
import { fileSource, saveItem, type Source } from '../services/library';
import { studyTitle } from '../domain/studyTypes';
import ReadAloud from './ReadAloud';
import TranscriptReader from './TranscriptReader';
import PdfCanvas from './pdf/PdfCanvas';
import PdfToolbar, { ZOOM_LEVELS } from './pdf/PdfToolbar';
import ReaderTools, { ReaderFind } from './pdf/ReaderTools';
import PdfThumbnails from './pdf/PdfThumbnails';
import type { SearchHit } from './pdf/pdfText';
import { usePdfDocument } from './pdf/usePdfDocument';
import { usePdfSelection } from './pdf/usePdfSelection';
import { usePageAnnotations } from '../hooks/useHighlights';
import type { FocusRegion, ToolMode } from './pdf/annotations';

interface PdfViewerProps {
  file: StudyFile;
  ownerId?: string;
  sourceVersion?: string;
  onClose: () => void;
  onAskAboutSelection: (selectedText: string) => void;
  isInline?: boolean;
  isSplitView?: boolean;
  onToggleSplitView?: () => void;
  focusPage?: number;
  focusQuote?: string;
  focusRegion?: FocusRegion;
}

const TOOL_CURSORS: Record<ToolMode, string> = {
  select: 'default', draw: 'crosshair', highlight: 'crosshair', eraser: 'cell', text: 'text',
};

const IMAGE_TYPES: StudyFile['type'][] = ['PNG', 'JPG', 'JPEG'];
const isImageFile = (type: StudyFile['type']) => IMAGE_TYPES.includes(type);
const imageMime = (type: StudyFile['type']) => type === 'PNG' ? 'image/png' : 'image/jpeg';

function validFocusPage(page?: number) {
  return page !== undefined && Number.isInteger(page) && page > 0 ? page : undefined;
}

function citationStyle(region: FocusRegion) {
  const [pageWidth, pageHeight] = region.pageSize;
  const [x0, y0, x1, y1] = region.bbox;
  if (![pageWidth, pageHeight, x0, y0, x1, y1].every(Number.isFinite) || pageWidth <= 0 || pageHeight <= 0) return undefined;
  const left = Math.max(0, Math.min(pageWidth, Math.min(x0, x1)));
  const right = Math.max(0, Math.min(pageWidth, Math.max(x0, x1)));
  const top = Math.max(0, Math.min(pageHeight, Math.min(y0, y1)));
  const bottom = Math.max(0, Math.min(pageHeight, Math.max(y0, y1)));
  if (right <= left || bottom <= top) return undefined;
  return {
    left: `${(left / pageWidth) * 100}%`, top: `${(top / pageHeight) * 100}%`,
    width: `${((right - left) / pageWidth) * 100}%`, height: `${((bottom - top) / pageHeight) * 100}%`,
  };
}

function TextPassage({ text, quote }: { text: string; quote?: string }) {
  const [hit, setHit] = useState<SearchHit>();
  const mark = useRef<HTMLElement>(null);
  useEffect(() => {
    mark.current?.scrollIntoView?.({ block: 'center' });
  }, [hit]);
  return <>
    {quote && <div className="flex flex-wrap items-center gap-2 text-sm">
      <ReaderFind source={text} page={1} quote={quote} onMatch={setHit} />
    </div>}
    <pre className="workspace-notes whitespace-pre-wrap break-words font-sans text-base leading-relaxed">
      {hit ? <>{text.slice(0, hit.start)}<mark ref={mark}>{text.slice(hit.start, hit.end)}</mark>{text.slice(hit.end)}</> : text}
    </pre>
  </>;
}

function TextReader({ file, sourceVersion = file.sourceVersion, focusQuote }: Pick<PdfViewerProps, 'file' | 'sourceVersion' | 'focusQuote'>) {
  const notes = useMemo(() => {
    if (file.type !== 'TXT' && file.type !== 'MD') return null;
    const bytes = atob(file.content);
    return new TextDecoder().decode(Uint8Array.from(bytes, char => char.charCodeAt(0)));
  }, [file.content, file.type]);
  const [preview, setPreview] = useState<string | null>();
  useEffect(() => {
    if (notes !== null) return;
    const controller = new AbortController();
    getDocumentPreview(file.id, sourceVersion, controller.signal).then(
      text => { if (!controller.signal.aborted) setPreview(text); },
      () => { if (!controller.signal.aborted) setPreview(null); },
    );
    return () => controller.abort();
  }, [file.id, sourceVersion, notes]);

  const text = notes ?? preview;
  return (
    <div className="space-y-4 p-4 sm:p-8">
      {notes === null && <>
        <a download={file.name} href={`data:application/octet-stream;base64,${file.content}`}
          className="underline text-accent break-words">Download {file.name}</a>
        {preview === undefined ? <p role="status">Loading text preview…</p> :
          preview === null ? <p role="alert">Could not load the preview. Download the original to read it.</p> :
          <p className="text-sm text-secondary">Extracted text from {file.type}. Images and formatting are omitted.
            Some text may be missing or out of order.</p>}
      </>}
      {text && <>
        <ReadAloud label={notes === null ? 'Read preview aloud' : 'Read document aloud'} getText={() => text} />
        {file.name.endsWith('.transcript.txt') ? <TranscriptReader text={text} quote={focusQuote} /> :
          <TextPassage key={focusQuote} text={text} quote={focusQuote?.trim()} />}
      </>}
    </div>
  );
}

function ImageReader({
  file, sourceVersion = file.sourceVersion, focusPage, focusRegion,
}: Pick<PdfViewerProps, 'file' | 'sourceVersion' | 'focusPage' | 'focusRegion'>) {
  const [preview, setPreview] = useState<string | null>();
  useEffect(() => {
    const controller = new AbortController();
    getDocumentPreview(file.id, sourceVersion, controller.signal).then(
      text => { if (!controller.signal.aborted) setPreview(text); },
      () => { if (!controller.signal.aborted) setPreview(null); },
    );
    return () => controller.abort();
  }, [file.id, sourceVersion]);
  const mime = imageMime(file.type);
  const region = focusRegion && (!focusPage || focusPage === 1) ? citationStyle(focusRegion) : undefined;
  return (
    <div className="space-y-4 p-4 sm:p-8">
      {file.content ? <div className="relative inline-block max-w-full align-top">
        <img src={`data:${mime};base64,${file.content}`} alt={file.name}
          className="block max-w-full h-auto mx-auto" />
        {region && <div data-citation-region="true" aria-hidden="true" className="pointer-events-none absolute"
          style={{ ...region, background: 'var(--color-paper-citation-fill)', border: '2px solid var(--color-paper-citation-edge)' }} />}
      </div> : <p role="alert">Original image unavailable. Download the extracted text or upload the source again.</p>}
      <div className="space-y-4">
        {file.content && <a download={file.name} href={`data:${mime};base64,${file.content}`}
          className="underline text-accent break-words">Download {file.name}</a>}
        {preview === undefined ? <p role="status">Loading OCR text…</p> :
          preview === null ? <p role="alert">Could not load extracted OCR text. Check the original image or upload it again.</p> :
          <>
            <p className="text-sm text-secondary">Extracted with local OCR. Check the original for accuracy; layout, math and handwriting may be lost.</p>
            <ReadAloud label="Read extracted text aloud" getText={() => preview} />
            <pre className="workspace-notes whitespace-pre-wrap break-words font-sans text-base leading-relaxed">{preview}</pre>
          </>}
      </div>
    </div>
  );
}

function PdfDocumentSession({
  file, ownerId, onClose, onAskAboutSelection, isInline = false, isSplitView = false,
  onToggleSplitView, focusPage, focusQuote, focusRegion, storageKey, sourceVersion,
}: PdfViewerProps & { storageKey: string | null }) {
  const targetPage = validFocusPage(focusPage);
  const pdfQuote = file.type === 'PDF' && !targetPage && !focusRegion ? focusQuote?.trim() : undefined;
  const focusKey = JSON.stringify([targetPage, targetPage && focusRegion, pdfQuote]);
  const [saved] = useState(() => loadReaderData(storageKey));
  const [navigation, setNavigation] = useState<{ focusKey: string; page: number; hit?: SearchHit }>({
    focusKey, page: targetPage ?? saved.page,
  });
  const [marked, setMarked] = useState(saved.bookmarks);
  const [storageError, setStorageError] = useState(false);
  const [highlightColor, setHighlightColor] = useState<string>(annotationColors.yellow);
  const [highlightOpacity, setHighlightOpacity] = useState(0.4);
  const [selectedTool, setToolMode] = useState<ToolMode>('select');
  const [scale, setScale] = useState<number | null>(null);
  const [rotation, setRotation] = useState(0);
  function rotate(delta: number) {
    setRotation(angle => (angle + delta + 360) % 360);
  }
  const [showThumbnails, setShowThumbnails] = useState(false);
  const thumbnailsId = useId();
  const [fitWidth, setFitWidth] = useState(0);
  const [fitScale, setFitScale] = useState(1);
  const { pdfDocument, pdfLoading, pdfError } = usePdfDocument(file.content, file.type);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLElement>(null);
  const readerRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const canFullscreen = document.fullscreenEnabled &&
    typeof HTMLElement.prototype.requestFullscreen === 'function' && typeof document.exitFullscreen === 'function';

  useEffect(() => {
    if (!canFullscreen || file.type !== 'PDF') return;
    function syncFullscreen() {
      setFullscreen(document.fullscreenElement === readerRef.current);
      setFullscreenError('');
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, [canFullscreen, file.type]);

  async function toggleFullscreen() {
    const reader = readerRef.current;
    if (!reader) return;
    const exiting = document.fullscreenElement === reader;
    try {
      if (exiting) await document.exitFullscreen();
      else await reader.requestFullscreen();
    } catch {
      setFullscreenError(exiting ? 'Could not exit fullscreen. Press Escape.' : 'Could not enter fullscreen. Check browser permissions.');
    }
  }

  useEffect(() => {
    const pane = containerRef.current;
    if (!pane || file.type !== 'PDF' || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setFitWidth(Math.max(1, Math.floor(entry.contentRect.width) - 16));
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [file.type]);
  const numPages = pdfDocument?.numPages ?? 0;
  const currentPage = numPages > 0 ? Math.min(navigation.page, numPages) : navigation.page;
  const bookmarks = useMemo(() => marked.filter(page => page <= numPages).sort((a, b) => a - b), [marked, numPages]);
  useEffect(() => {
    if (storageKey && numPages) {
      setStorageError(!saveReaderData(storageKey, { page: currentPage, bookmarks }));
    }
  }, [storageKey, numPages, currentPage, bookmarks]);
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
      containerRef.current.scrollLeft = 0;
    }
  }, [currentPage, rotation]);
  const { annotations, edit, saveError, pending, unavailable, canEdit } =
    usePageAnnotations(file.type === 'PDF' ? file.id : undefined, currentPage);
  const toolMode = canEdit ? selectedTool : 'select';
  const { selectedText, clearSelection, askAboutSelection, highlightSelection } = usePdfSelection({
    file, currentPage, rotation, toolMode, highlightColor, containerRef, canvasRef, edit, onAskAboutSelection,
  });
  const [draft, setDraft] = useState<{ text: string; source: Source; question?: string }>();
  const [saving, setSaving] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    if (selectedText && !draft) {
      setLibraryError('');
      setConfirmation('');
    }
  }, [selectedText, draft]);

  function startDraft(card: boolean) {
    const layer = containerRef.current?.querySelector('.pdf-text-layer');
    const selection = window.getSelection();
    if (!selection || !layer?.contains(selection.anchorNode) || !layer.contains(selection.focusNode)) {
      setLibraryError('Select text within one PDF page.');
      return;
    }
    // Legacy files use "original" only for local reader storage.
    const source = { ...fileSource(file), source_version: file.sourceVersion ?? (sourceVersion === 'original' ? undefined : sourceVersion),
      page_index: currentPage - 1, quote: [...selectedText].slice(0, 2000).join('') };
    const passage = { text: selectedText, source };
    clearSelection();
    setLibraryError('');
    if (card) setDraft({ ...passage, question: '' });
    else void savePassage(passage);
  }

  async function savePassage(passage: NonNullable<typeof draft>) {
    const { text, source, question } = passage;
    const front = question?.trim();
    if (saving || (question !== undefined && !front)) return;
    setDraft(passage);
    setSaving(true);
    setLibraryError('');
    try {
      await saveItem({
        kind: front ? 'cards' : 'note', title: studyTitle(front || text.split('\n')[0]),
        body: front ? `${front}\n${text}` : text, sources: [source],
        data: front ? { cards: [{ front, back: text, sourceIndexes: [0] }] } : undefined,
      });
      setDraft(undefined);
      setConfirmation(front ? 'Card saved to Library.' : 'Note saved to Library.');
    } catch (error) {
      setLibraryError(error instanceof Error && !(error instanceof TypeError)
        ? error.message : 'Check your connection and Library before retrying.');
    } finally {
      setSaving(false);
    }
  }

  // Adjust only when the citation target changes, so manual navigation remains independent.
  if (navigation.focusKey !== focusKey) {
    setNavigation({ focusKey, page: targetPage ?? navigation.page });
  }

  function setCurrentPage(page: number) {
    setNavigation({ focusKey, page });
  }

  function zoomStep(direction: number) {
    const percent = (scale ?? fitScale) * 100;
    const levels = direction > 0 ? ZOOM_LEVELS : [...ZOOM_LEVELS].reverse();
    const next = levels.find(level => (level - percent) * direction > 0.01);
    if (next) setScale(next / 100);
  }

  function toggleBookmark() {
    setMarked(bookmarks.includes(currentPage)
      ? bookmarks.filter(page => page !== currentPage) : [...bookmarks, currentPage]);
  }

  function clearAllAnnotations() {
    if (confirm('Clear all annotations on this page?')) {
      edit({ remove: annotations.map(mark => mark.id) });
    }
  }

  return (
    <div ref={readerRef} className={fullscreen ? 'workspace-reader bg-surface'
      : isInline ? 'workspace-reader flex flex-col h-full'
      : 'workspace-reader workspace-dialog fixed inset-0 z-50 flex items-center justify-center'}>
      <div className={isInline || fullscreen ? 'flex flex-col h-full min-h-0' : 'bg-surface rounded-lg shadow-2xl w-full h-full max-w-6xl max-h-[90vh] flex flex-col min-h-0'}>
        <div className="max-h-[50%] overflow-y-auto shrink-0">
        <PdfToolbar name={file.name} isPdf={file.type === 'PDF'} onClose={onClose} isInline={isInline} isSplitView={isSplitView}
          onToggleSplitView={onToggleSplitView} currentPage={currentPage} numPages={numPages}
          onPageChange={setCurrentPage} scale={scale} zoomStep={zoomStep} onScaleChange={setScale}
          rotation={rotation} onRotate={rotate}
          canEdit={canEdit} toolMode={toolMode} onToolChange={setToolMode} highlightColor={highlightColor}
          onColorChange={setHighlightColor} highlightOpacity={highlightOpacity}
          onOpacityChange={setHighlightOpacity} onClear={clearAllAnnotations} />
        {pdfDocument && numPages > 0 && (
          <ReaderTools key={focusKey} pdf={pdfDocument} page={currentPage} quote={pdfQuote} bookmarks={bookmarks}
            fullscreen={fullscreen} onToggleFullscreen={canFullscreen ? toggleFullscreen : undefined}
            onBookmark={toggleBookmark} onPageChange={setCurrentPage}
            onMatch={hit => {
              if (hit) setToolMode('select');
              setNavigation({ focusKey, page: hit?.page ?? currentPage, hit });
            }}
            showThumbnails={showThumbnails} onToggleThumbnails={() => setShowThumbnails(open => !open)}
            thumbnailsId={thumbnailsId} />
        )}
        <p aria-live="polite" className="empty:hidden px-3 py-1 text-sm">{fullscreenError}</p>
        {storageError && <p role="status" className="px-3 py-1 text-sm text-secondary">
          This browser keeps your page and bookmarks only until you close the reader.
        </p>}
        </div>
        {showThumbnails && pdfDocument && numPages > 0 && <div id={thumbnailsId} className="shrink-0">
          <PdfThumbnails pdf={pdfDocument} rotation={rotation} page={currentPage} onPageChange={setCurrentPage} />
        </div>}
        {file.type === 'PDF' && (unavailable || saveError) && (
          <p role="alert" className="px-4 py-2 bg-error-soft text-error">
            {unavailable ? 'Annotation sync is unavailable. You can still read and bookmark pages.'
              : 'Could not save your annotation. Check your connection and try again.'}
          </p>
        )}
        {pending > 0 && <p role="status" className="px-4 py-1 text-secondary">Saving annotations…</p>}
        <section ref={containerRef} aria-label={`Document: ${file.name}`} tabIndex={0} className="flex-1 overflow-auto min-h-0"
          onKeyDown={event => {
            if (!numPages || event.target !== event.currentTarget || event.repeat ||
              event.ctrlKey || event.altKey || event.metaKey) return;
            if (event.key.toLowerCase() === 'r') return rotate(event.shiftKey ? -90 : 90);
            if (event.shiftKey && event.key !== '+') return;
            switch (event.key.toLowerCase()) {
              case 'b': return toggleBookmark();
              case '+': case '=': return zoomStep(1);
              case '-': return zoomStep(-1);
              case '0': return setScale(null);
              case 'arrowleft':
                event.preventDefault();
                return setCurrentPage(Math.max(1, currentPage - 1));
              case 'arrowright':
                event.preventDefault();
                return setCurrentPage(Math.min(numPages, currentPage + 1));
            }
          }}
          style={{
            background: 'var(--color-bg-secondary)',
            cursor: TOOL_CURSORS[toolMode],
          }}>
          {pdfLoading && <p role="status" className="p-4 text-secondary">Opening PDF…</p>}
          {pdfError && <p role="alert" className="m-4 rounded-lg p-4 bg-error-soft text-error">Could not open this PDF. Close it and try again.</p>}
          <div className="workspace-document-page mx-auto shadow-sm relative"
            style={{
              width: file.type === 'PDF' || isImageFile(file.type) ? 'fit-content' : 'min(100%, 76ch)',
              maxWidth: file.type === 'PDF' ? undefined : '100%',
              background: file.type === 'PDF' ? 'var(--color-paper)' : 'var(--color-bg-primary)',
            }}>
            {file.type === 'PDF' ? (
              <PdfCanvas pdfDocument={pdfDocument} currentPage={currentPage} scale={scale ?? 1}
                rotation={rotation}
                fitWidth={scale === null ? fitWidth : 0} onFitScale={setFitScale}
                canvasRef={canvasRef} annotations={annotations} edit={edit}
                toolMode={toolMode} highlightColor={highlightColor} highlightOpacity={highlightOpacity}
                focusPage={targetPage} focusRegion={focusRegion} searchHit={navigation.hit} />
            ) : isImageFile(file.type) ? (
              <ImageReader file={file} sourceVersion={sourceVersion} focusPage={targetPage} focusRegion={focusRegion} />
            ) : <TextReader file={file} sourceVersion={sourceVersion} focusQuote={focusQuote} />}
          </div>
          {selectedText && !draft && (
            <div onMouseDown={event => event.preventDefault()} className="fixed z-50 w-max max-w-[95vw]" style={{ bottom: '5rem', left: '50%', transform: 'translateX(-50%)' }}>
              <div className="flex flex-wrap justify-center items-center gap-2 px-3 py-2 rounded-xl shadow-xl border"
                style={{ background: 'var(--color-bg-elevated)', borderColor: 'var(--color-border-light)' }}>
                {canEdit && <button onClick={highlightSelection}
                  className="px-3 py-1.5 rounded-lg font-medium text-sm transition-[color,background-color,transform] hover:scale-105 flex items-center gap-1.5"
                  style={{ background: `${highlightColor}40`, color: 'var(--color-text-primary)' }}>
                  <Highlighter className="w-3.5 h-3.5" /> Highlight
                </button>}
                <button onClick={askAboutSelection}
                  className="px-3 py-1.5 rounded-lg font-medium text-sm transition-[color,background-color,transform] hover:scale-105 flex items-center gap-1.5"
                  style={{ background: 'var(--color-action)', color: 'var(--color-on-action)' }}>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  Ask AI
                </button>
                {file.type === 'PDF' && ownerId && <>
                  <button className="rounded-lg hover:bg-hover px-3 py-2 text-sm font-medium" onClick={() => startDraft(false)}>Save note</button>
                  <button className="rounded-lg hover:bg-hover px-3 py-2 text-sm font-medium" onClick={() => startDraft(true)}>Make card</button>
                </>}
                <button onClick={clearSelection}
                  aria-label="Close selection actions" className="p-1.5 rounded-lg hover:bg-hover transition-colors">
                  <X className="w-3.5 h-3.5" style={{ color: 'var(--color-text-secondary)' }} />
                </button>
              </div>
            </div>
          )}
        </section>
        {draft && !saving && (
          <form className="flex flex-wrap items-center gap-2 p-3 text-sm border-t max-h-[45%] overflow-auto"
            onSubmit={event => { event.preventDefault(); void savePassage(draft); }}>
            <p className="w-full truncate">Page {draft.source.page_index! + 1} · {draft.text}</p>
            {draft.question !== undefined && <input autoFocus aria-label="Card question" placeholder="Write a question for this passage"
              className="min-w-0 flex-auto rounded-lg border bg-surface p-2 text-base" value={draft.question}
              onChange={event => setDraft({ ...draft, question: event.target.value })} />}
            <button className="rounded-lg px-3 py-2 disabled:opacity-50 bg-action text-on-action"
              disabled={draft.question !== undefined && !draft.question.trim()}>
              {draft.question === undefined ? 'Retry note' : 'Save card'}
            </button>
            <button type="button" className="rounded-lg hover:bg-hover px-3 py-2"
              onClick={() => { setDraft(undefined); setLibraryError(''); containerRef.current?.focus(); }}>Cancel</button>
          </form>
        )}
        {libraryError && (draft || selectedText) && <p role="alert" className="px-3 py-2 text-sm text-error">{libraryError}</p>}
        {(saving || confirmation) && <p role="status" className="px-3 py-2 text-sm">
          {saving ? (draft?.question === undefined ? 'Saving note…' : 'Saving card…') : confirmation}
        </p>}
      </div>
    </div>
  );
}

export default function PdfViewer(props: PdfViewerProps) {
  const { file, ownerId, sourceVersion = file.sourceVersion } = props;
  const key = JSON.stringify([ownerId, file.id, file.type, sourceVersion]);
  const storageKey = file.type === 'PDF' ? readerKey(ownerId, file.id, sourceVersion) : null;
  return <PdfDocumentSession key={key} {...props} storageKey={storageKey} />;
}
