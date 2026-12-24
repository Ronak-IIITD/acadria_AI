import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

interface Props {
  pdf: PDFDocumentProxy;
  page: number;
  rotation: number;
  onPageChange: (page: number) => void;
}

function Thumbnail({ pdf, number, current, onSelect, rotation }: {
  rotation: number;
  pdf: PDFDocumentProxy; number: number; current: boolean; onSelect: (page: number) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (visible || !buttonRef.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setVisible(true);
    }, { rootMargin: '200px' });
    observer.observe(buttonRef.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let disposed = false;
    let task: RenderTask | undefined;
    async function draw() {
      try {
        const pdfPage = await pdf.getPage(number);
        if (disposed) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const context = canvas.getContext('2d');
        if (!context) return;
        const angle = ((pdfPage.rotate ?? 0) + rotation) % 360;
        const base = pdfPage.getViewport({ scale: 1, rotation: angle });
        const viewport = pdfPage.getViewport({ scale: base.width > 0 ? 88 / base.width : 0.2, rotation: angle });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(viewport.width * dpr));
        canvas.height = Math.max(1, Math.round(viewport.height * dpr));
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        task = pdfPage.render({
          canvas, canvasContext: context, viewport,
          transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
        });
        await task.promise;
      } catch (error) {
        if (disposed || (error instanceof Error && error.name === 'RenderingCancelledException')) return;
      }
    }
    void draw();
    return () => {
      disposed = true;
      task?.cancel();
    };
  }, [pdf, number, visible, rotation]);

  return (
    <button ref={buttonRef} type="button" aria-label={`Go to page ${number}`} aria-current={current ? 'page' : undefined}
      onClick={() => onSelect(number)}
      className={`flex shrink-0 flex-col items-center gap-1 rounded-lg border p-1 transition-colors ${current ? 'border-action bg-selected' : 'border-default hover:bg-hover'}`}>
      <canvas ref={canvasRef} aria-hidden="true" className="block rounded-sm border border-default"
        style={{ width: 88, height: 112, background: 'var(--color-paper)' }} />
      <span className="text-xs font-medium">{number}</span>
    </button>
  );
}

export default function PdfThumbnails({ pdf, page, onPageChange, rotation }: Props) {
  const stripRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const active = stripRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [page]);
  return (
    <section ref={stripRef} aria-label="Page thumbnails"
      className="flex gap-2 overflow-x-auto px-3 pb-2 pt-1" style={{ background: 'var(--color-bg-elevated)' }}>
      {Array.from({ length: pdf.numPages }, (_, index) => index + 1).map(number => (
        <Thumbnail key={number} pdf={pdf} rotation={rotation} number={number} current={number === page} onSelect={onPageChange} />
      ))}
    </section>
  );
}
