import type { PDFDocumentProxy } from 'pdfjs-dist';

export type SearchHit = { page: number; start: number; end: number };
export const MATCH_LIMIT = 10_000;

function normalize(text: string) {
  return text.trim().replace(/\s+/g, ' ');
}

export async function pageText(pdf: PDFDocumentProxy, page: number) {
  const source = await pdf.getPage(page);
  const { items } = await source.getTextContent();
  return items.map(item => 'str' in item ? normalize(item.str) : '').filter(Boolean).join(' ');
}

export async function findMatches(source: PDFDocumentProxy | string, query: string, signal: AbortSignal, automatic = false) {
  // Plain previews need original offsets, including newlines and Unicode.
  const term = typeof source === 'string' ? query.trim() : normalize(query).toLowerCase();
  const pages = typeof source === 'string' ? 1 : source.numPages;
  const limit = automatic ? 2 : MATCH_LIMIT;
  const matches: SearchHit[] = [];
  let skipped = 0;
  if (term) {
    for (let page = 1; page <= pages && !signal.aborted; page++) {
      try {
        const text = typeof source === 'string' ? source : (await pageText(source, page)).toLowerCase();
        let start = text.indexOf(term);
        while (start >= 0 && matches.length < limit) {
          const end = start + term.length;
          matches.push({ page, start, end });
          start = text.indexOf(term, automatic ? start + 1 : end);
        }
        if (matches.length === limit) break;
      } catch {
        skipped++;
      }
    }
  }
  return { matches, skipped };
}

// The text layer follows PDF.js item order. Mark only the active match, outside the annotation canvas.
export function markMatch(layer: HTMLElement, hit: SearchHit) {
  const marks: HTMLElement[] = [];
  let offset = 0;
  for (const span of layer.querySelectorAll('span')) {
    if (span.children.length) continue;
    const raw = span.textContent ?? '';
    const text = normalize(raw).toLowerCase();
    if (!text) continue;
    const end = offset + text.length;
    if (end > hit.start && offset < hit.end) {
      const mark = document.createElement('mark');
      mark.dataset.searchHit = '';
      const padding = raw.length - raw.trimStart().length;
      const exact = raw.trim().length === text.length;
      const from = exact ? padding + Math.max(0, hit.start - offset) : 0;
      const to = exact ? padding + Math.min(text.length, hit.end - offset) : raw.length;
      mark.textContent = raw.slice(from, to);
      span.replaceChildren(raw.slice(0, from), mark, raw.slice(to));
      marks.push(mark);
    }
    if (end >= hit.end) break;
    offset = end + 1;
  }
  marks[0]?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  return () => {
    for (const mark of marks) {
      const span = mark.parentElement;
      if (span) span.textContent = span.textContent;
    }
  };
}
