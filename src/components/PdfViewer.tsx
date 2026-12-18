import { useEffect, useMemo, useRef, useState } from 'react';
import { Highlighter, X } from 'lucide-react';
import type { StudyFile } from '../types';
import { annotationColors } from '../styles/annotationColors';
import PdfCanvas from './pdf/PdfCanvas';
import PdfToolbar from './pdf/PdfToolbar';
import { usePdfDocument } from './pdf/usePdfDocument';
import { usePdfSelection } from './pdf/usePdfSelection';
import { usePageAnnotations } from '../hooks/useHighlights';
import type { FocusRegion, ToolMode } from './pdf/annotations';

interface PdfViewerProps {
  file: StudyFile;
  onClose: () => void;
  onAskAboutSelection: (selectedText: string) => void;
  isInline?: boolean;
  isSplitView?: boolean;
  onToggleSplitView?: () => void;
  focusPage?: number;
  focusRegion?: FocusRegion;
}

const TOOL_CURSORS: Record<ToolMode, string> = {
  select: 'default', draw: 'crosshair', highlight: 'crosshair', eraser: 'cell', text: 'text',
};

function validFocusPage(page?: number) {
  return page !== undefined && Number.isInteger(page) && page > 0 ? page : undefined;
}

function PdfDocumentSession({
  file, onClose, onAskAboutSelection, isInline = false, isSplitView = false,
  onToggleSplitView, focusPage, focusRegion,
}: PdfViewerProps) {
  const targetPage = validFocusPage(focusPage);
  const [navigation, setNavigation] = useState({ focusPage: targetPage, page: targetPage ?? 1 });
  const [highlightColor, setHighlightColor] = useState<string>(annotationColors.yellow);
  const [highlightOpacity, setHighlightOpacity] = useState(0.4);
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [scale, setScale] = useState<number | null>(null);
  const [fitWidth, setFitWidth] = useState(0);
  const [fitScale, setFitScale] = useState(1);
  const { pdfDocument, pdfLoading, pdfError } = usePdfDocument(file.content, file.type);
  const notes = useMemo(() => {
    if (file.type !== 'TXT' && file.type !== 'MD') return null;
    const bytes = atob(file.content);
    return new TextDecoder().decode(Uint8Array.from(bytes, char => char.charCodeAt(0)));
  }, [file.content, file.type]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLElement>(null);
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
  const { annotations, edit, saveError, pending, unavailable } =
    usePageAnnotations(file.type === 'PDF' ? file.id : undefined, currentPage);
  const { selectedText, clearSelection, askAboutSelection, highlightSelection } = usePdfSelection({
    file, currentPage, toolMode, highlightColor, containerRef, canvasRef, edit, onAskAboutSelection,
  });

  // Adjust only when the citation target changes, so manual navigation remains independent.
  if (navigation.focusPage !== targetPage) {
    setNavigation({ focusPage: targetPage, page: targetPage ?? navigation.page });
  }

  function setCurrentPage(page: number) {
    setNavigation(previous => ({ ...previous, page }));
  }

  function clearAllAnnotations() {
    if (confirm('Clear all annotations on this page?')) {
      edit({ remove: annotations.map(mark => mark.id) });
    }
  }

  return (
    <div className={isInline ? 'workspace-reader flex flex-col h-full' : 'workspace-reader workspace-dialog fixed inset-0 z-50 flex items-center justify-center'}>
      <div className={isInline ? 'flex flex-col h-full min-h-0' : 'bg-surface rounded-lg shadow-2xl w-full h-full max-w-6xl max-h-[90vh] flex flex-col min-h-0'}>
        <PdfToolbar name={file.name} isPdf={file.type === 'PDF'} onClose={onClose} isInline={isInline} isSplitView={isSplitView}
          onToggleSplitView={onToggleSplitView} currentPage={currentPage} numPages={numPages}
          onPageChange={setCurrentPage} scale={scale} fitScale={fitScale} onScaleChange={setScale}
          toolMode={toolMode} onToolChange={setToolMode} highlightColor={highlightColor}
          onColorChange={setHighlightColor} highlightOpacity={highlightOpacity}
          onOpacityChange={setHighlightOpacity} onClear={clearAllAnnotations} />
        {file.type === 'PDF' && (unavailable || saveError) && (
          <p role="alert" className="px-4 py-2 bg-error-soft text-error">
            {unavailable ? 'Annotation sync is unavailable. Reconnect your account to make changes.'
              : 'Could not save your annotation. Check your connection and try again.'}
          </p>
        )}
        {pending > 0 && <p role="status" className="px-4 py-1 text-secondary">Saving annotations…</p>}
        <section ref={containerRef} aria-label={`Document: ${file.name}`} className="flex-1 overflow-auto min-h-0"
          style={{
            background: 'var(--color-bg-secondary)',
            cursor: TOOL_CURSORS[toolMode],
          }}>
          {pdfLoading && <p role="status" className="p-4 text-secondary">Opening PDF…</p>}
          {pdfError && <p role="alert" className="m-4 rounded-lg p-4 bg-error-soft text-error">Could not open this PDF. Close it and try again.</p>}
          <div className="workspace-document-page mx-auto shadow-sm relative"
            style={{ width: file.type === 'PDF' ? 'fit-content' : 'min(100%, 76ch)', background: file.type === 'PDF' ? 'var(--color-paper)' : 'var(--color-bg-primary)' }}>
            {file.type === 'PDF' ? (
              <PdfCanvas pdfDocument={pdfDocument} currentPage={currentPage} scale={scale ?? 1}
                fitWidth={scale === null ? fitWidth : 0} onFitScale={setFitScale}
                canvasRef={canvasRef} annotations={annotations} edit={edit}
                toolMode={toolMode} highlightColor={highlightColor} highlightOpacity={highlightOpacity}
                focusPage={targetPage} focusRegion={focusRegion} />
            ) : notes === null ? (
              <div className="p-8">
                <p className="mb-3">Preview is unavailable for {file.type} files. Open the original in a compatible app.</p>
                <a download={file.name} href={`data:application/octet-stream;base64,${file.content}`}
                  className="underline text-accent">Download {file.name}</a>
              </div>
            ) : (
              <div className="p-8 prose max-w-none">
                <pre className="workspace-notes whitespace-pre-wrap font-sans text-base leading-relaxed">{notes}</pre>
              </div>
            )}
          </div>
          {selectedText && (
            <div onMouseDown={event => event.preventDefault()} className="fixed z-50 animate-fade-in-up" style={{ bottom: '5rem', left: '50%', transform: 'translateX(-50%)' }}>
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl shadow-xl border"
                style={{ background: 'var(--color-bg-elevated)', borderColor: 'var(--color-border-light)' }}>
                {file.type === 'PDF' && <button onClick={highlightSelection}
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
                <button onClick={clearSelection}
                  aria-label="Close selection actions" className="p-1.5 rounded-lg hover:bg-hover transition-colors">
                  <X className="w-3.5 h-3.5" style={{ color: 'var(--color-text-secondary)' }} />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function PdfViewer(props: PdfViewerProps) {
  return <PdfDocumentSession key={props.file.id} {...props} />;
}
