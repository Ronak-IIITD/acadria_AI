import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Bookmark, ChevronDown, ChevronUp, LayoutGrid, Maximize, Minimize, Search } from 'lucide-react';
import { findMatches, MATCH_LIMIT, pageText, type SearchHit } from './pdfText';
import ReadAloud from '../ReadAloud';

interface Props {
  pdf: PDFDocumentProxy;
  page: number;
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

export default function ReaderTools({ pdf, page, bookmarks, onBookmark, onPageChange, onMatch,
  showThumbnails, onToggleThumbnails, thumbnailsId, fullscreen, onToggleFullscreen }: Props) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof findMatches>>>();
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const search = useRef<AbortController | null>(null);
  useEffect(() => () => search.current?.abort(), []);

  function jump(step: number) {
    if (!result?.matches.length) return;
    const next = (index + step + result.matches.length) % result.matches.length;
    setIndex(next);
    onMatch(result.matches[next]);
  }

  async function submit() {
    if (result) return jump(1);
    if (!query.trim() || busy) return;
    const controller = new AbortController();
    search.current = controller;
    setBusy(true);
    const found = await findMatches(pdf, query, controller.signal);
    if (controller.signal.aborted) return;
    setBusy(false);
    setResult(found);
    setIndex(0);
    onMatch(found.matches[0]);
  }

  return <div className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm bg-surface">
    <form className="flex items-center min-w-0 flex-1 basis-48" onSubmit={event => {
      event.preventDefault();
      void submit();
    }}>
      <input type="search" aria-label="Find in PDF" placeholder="Find in PDF" maxLength={200}
        className="min-w-0 w-full rounded-lg bg-sidebar px-3 py-2" value={query}
        onChange={event => {
          search.current?.abort();
          setBusy(false);
          setQuery(event.target.value);
          setResult(undefined);
          onMatch();
        }} />
      <button className="button-icon" aria-label="Search PDF" disabled={busy || !query.trim()}><Search size={16} /></button>
    </form>
    <span aria-live="polite" aria-atomic="true" className="empty:hidden">
      {busy ? 'Searching…' : result && (result.matches.length
        ? `${index + 1} of ${result.matches.length}${result.matches.length === MATCH_LIMIT ? '+' : ''}` : 'No matches')}
      {!!result?.skipped && ` · ${result.skipped} pages unreadable`}
    </span>
    {!!result?.matches.length && <>
      <button className="button-icon" aria-label="Previous match" onClick={() => jump(-1)}><ChevronUp size={16} /></button>
      <button className="button-icon" aria-label="Next match" onClick={() => jump(1)}><ChevronDown size={16} /></button>
    </>}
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
