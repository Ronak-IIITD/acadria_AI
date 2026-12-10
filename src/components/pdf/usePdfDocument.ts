import { useEffect, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export function usePdfDocument(content: string, type: string) {
  const [result, setResult] = useState<{
    content: string;
    type: string;
    document?: PDFDocumentProxy;
    error?: boolean;
  }>({ content, type });

  // A source revisited after cleanup must not revive its already-destroyed document.
  if (result.content !== content || result.type !== type) {
    setResult({ content, type });
  }

  useEffect(() => {
    if (type !== 'PDF') return;
    let disposed = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;

    async function load() {
      try {
        const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
        if (disposed) return;
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        const bytes = Uint8Array.from(atob(content), character => character.charCodeAt(0));
        loadingTask = pdfjs.getDocument({ data: bytes });
        const document = await loadingTask.promise;
        if (!disposed) setResult({ content, type, document });
      } catch (error) {
        if (disposed) return;
        console.error('Error loading PDF:', error);
        setResult({ content, type, error: true });
      }
    }

    void load();
    return () => {
      disposed = true;
      // The loading task owns the document and its worker, including after resolution.
      void loadingTask?.destroy().catch(error => console.error('Error closing PDF:', error));
    };
  }, [content, type]);

  const current = result.content === content && result.type === type ? result : null;
  return {
    pdfDocument: type === 'PDF' ? current?.document : undefined,
    pdfError: type === 'PDF' && !!current?.error,
    pdfLoading: type === 'PDF' && !current?.document && !current?.error,
  };
}
