import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Bookmark, ChevronDown, ChevronUp, LayoutGrid, Maximize, Minimize, Search } from 'lucide-react';
import { findMatches, MATCH_LIMIT, pageText, type SearchHit } from './pdfText';
import ReadAloud from '../ReadAloud';

interface Props {
  pdf: PDFDocumentProxy;
  page: number;
  quote?: string;
  bookmarks: number[];
  onBookmark: () => void;
  onPageChange: (page: number) => void;
  onMatch: (hit?: SearchHit) => void;
  showThumbnails: boolean;
  onToggleThumbnails: () => void;
  thumbnailsId: string;
  fullscreen: boolean;
  onToggleFullscreen?: () => void;
}

const queryLimit = 2000;

export function ReaderFind({ source, page, quote = '', onMatch }: Pick<Props, 'page' | 'quote' | 'onMatch'> & {
  source: PDFDocumentProxy | string;
}) {
  const label = typeof source === 'string' ? 'document' : 'PDF';
  const [query, setQuery] = useState(quote.slice(0, queryLimit));
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof findMatches>>>();
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const search = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!quote) return;
    if (quote.length > queryLimit || (typeof source === 'string' ? source.length > 2_000_000 : source.numPages > 32)) {
      setNotice('Search manually to locate this passage.');
    } else {
      void submit(true);
    }
  }, [source, quote]);
  useEffect(() => {
    setBusy(false);
    return () => search.current?.abort();
  }, [page]);

  function jump(step: number) {
    if (!result?.matches.length) return;
    const next = (index + step + result.matches.length) % result.matches.length;
    setIndex(next);
    onMatch(result.matches[next]);
  }

  async function submit(automatic = false) {
    if (result) return jump(1);
    if (!query.trim() || (busy && !automatic)) return;
    const controller = new AbortController();
    search.current = controller;
    setNotice('');
    setBusy(true);
    const found = await findMatches(source, query, controller.signal, automatic);
    if (controller.signal.aborted) return;
    setBusy(false);
    if (automatic && (found.matches.length !== 1 || found.skipped)) {
      setNotice(found.skipped ? 'Some pages were unreadable. Search manually.'
        : found.matches.length ? 'Multiple matches. Search manually to choose a passage.' : 'No matches. Try a shorter phrase.');
      return;
    }
    setResult(found);
    setIndex(0);
    onMatch(found.matches[0]);
  }

  return <>
    <form className="flex items-center min-w-0 flex-1 basis-48" onSubmit={event => {
      event.preventDefault();
      void submit();
    }}>
      <input type="search" aria-label={`Find in ${label}`} placeholder={`Find in ${label}`} maxLength={queryLimit}
        className="min-w-0 w-full rounded-lg bg-sidebar px-3 py-2" value={query}
        onChange={event => {
          search.current?.abort();
          setNotice('');
          setBusy(false);
          setQuery(event.target.value);
          setResult(undefined);
          onMatch();
        }} />
      <button className="button-icon" aria-label={`Search ${label}`} disabled={busy || !query.trim()}><Search size={16} /></button>
    </form>
    <span aria-live="polite" aria-atomic="true" className="empty:hidden">
      {notice || (busy ? 'Searching…' : result && (result.matches.length
        ? `${index + 1} of ${result.matches.length}${result.matches.length === MATCH_LIMIT ? '+' : ''}` : 'No matches'))}
      {!!result?.skipped && ` · ${result.skipped} pages unreadable`}
    </span>
    {!!result?.matches.length && <>
      <button className="button-icon" aria-label="Previous match" onClick={() => jump(-1)}><ChevronUp size={16} /></button>
      <button className="button-icon" aria-label="Next match" onClick={() => jump(1)}><ChevronDown size={16} /></button>
    </>}
  </>;
}

export default function ReaderTools({ pdf, page, quote, bookmarks, onBookmark, onPageChange, onMatch,
  showThumbnails, onToggleThumbnails, thumbnailsId, fullscreen, onToggleFullscreen }: Props) {
  return <div className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm bg-surface">
    <ReaderFind source={pdf} page={page} quote={quote} onMatch={onMatch} />
    <button className="button-icon" title="Bookmark page (B in document)" aria-label="Bookmark page"
      onClick={onBookmark} aria-pressed={bookmarks.includes(page)}>
      <Bookmark size={16} fill={bookmarks.includes(page) ? 'currentColor' : 'none'} />
    </button>
    <button type="button" className="button-icon" title="Page thumbnails" aria-label="Page thumbnails"
      aria-expanded={showThumbnails} aria-controls={thumbnailsId} onClick={onToggleThumbnails}>
      <LayoutGrid size={16} />
    </button>
    <button type="button" className="button-icon" aria-pressed={fullscreen}
      aria-label={onToggleFullscreen ? 'Fullscreen' : 'Fullscreen unavailable'}
      title={!onToggleFullscreen ? 'Fullscreen unavailable' : fullscreen ? 'Exit fullscreen (Esc)' : 'Enter fullscreen'}
      disabled={!onToggleFullscreen} onClick={onToggleFullscreen}>
      {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
    </button>
    <select className="bg-surface py-2" aria-label="Bookmarks" disabled={!bookmarks.length} value=""
      onChange={event => onPageChange(Number(event.target.value))}>
      <option value="" disabled>Bookmarks</option>
      {bookmarks.map(value => <option key={value} value={value}>Page {value}</option>)}
    </select>
    <ReadAloud key={page} label="Read page aloud" getText={() => pageText(pdf, page)} />
  </div>;
}
