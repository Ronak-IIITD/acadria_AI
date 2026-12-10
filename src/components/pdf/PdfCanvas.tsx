import { useEffect, useRef, useState } from 'react';
import type { Dispatch, MouseEvent, RefObject, SetStateAction } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { highlightFill, intersectsEraser, paintAnnotations } from './annotations';
import type { Annotation, FocusRegion, Point, ToolMode } from './annotations';

interface PdfCanvasProps {
  pdfDocument?: PDFDocumentProxy;
  currentPage: number;
  scale: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  annotations: Annotation[];
  setAnnotations: Dispatch<SetStateAction<Annotation[]>>;
  toolMode: ToolMode;
  highlightColor: string;
  highlightOpacity: number;
  focusPage?: number;
  focusRegion?: FocusRegion;
}

export default function PdfCanvas({
  pdfDocument, currentPage, scale, canvasRef, annotations, setAnnotations,
  toolMode, highlightColor, highlightOpacity, focusPage, focusRegion,
}: PdfCanvasProps) {
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<Point[] | null>(null);
  const [geometry, setGeometry] = useState<{
    document: PDFDocumentProxy; page: number; scale: number;
    width: number; height: number; dpr: number;
  } | null>(null);
  const currentGeometry = geometry && geometry.document === pdfDocument && geometry.page === currentPage &&
    geometry.scale === scale ? geometry : null;

  useEffect(() => {
    if (!pdfDocument || currentPage < 1 || currentPage > pdfDocument.numPages) return;
    let disposed = false;
    let renderTask: RenderTask | undefined;
    async function render() {
      try {
        const page = await pdfDocument!.getPage(currentPage);
        if (disposed) return;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d', { alpha: false });
        if (!canvas || !context) return;
        const viewport = page.getViewport({ scale });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = viewport.width * dpr;
        canvas.height = viewport.height * dpr;
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        context.scale(dpr, dpr);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        setGeometry({ document: pdfDocument!, page: currentPage, scale,
          width: viewport.width, height: viewport.height, dpr });
        renderTask = page.render({ canvas, canvasContext: context, viewport });
        await renderTask.promise;
      } catch (error) {
        if (disposed || (error instanceof Error && error.name === 'RenderingCancelledException')) return;
        console.error('Error rendering page:', error);
      }
    }
    void render();
    return () => {
      disposed = true;
      renderTask?.cancel();
    };
  }, [pdfDocument, currentPage, scale, canvasRef]);

  useEffect(() => {
    gesture.current = null;
  }, [pdfDocument, currentPage, scale, toolMode]);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const { width = 0, height = 0, dpr = 1 } = currentGeometry ?? {};
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    paintAnnotations(canvas, annotations, currentPage, highlightOpacity, dpr, focusPage, focusRegion);
  }, [currentGeometry, annotations, currentPage, highlightOpacity, focusPage, focusRegion, toolMode]);

  function getPoint(event: MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!currentGeometry || rect.width <= 0 || rect.height <= 0) return null;
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  function handleMouseDown(event: MouseEvent<HTMLCanvasElement>) {
    const point = getPoint(event);
    if (!point) return;
    if (toolMode === 'draw' || toolMode === 'eraser' || toolMode === 'highlight') {
      gesture.current = [point];
    } else if (toolMode === 'text') {
      const text = prompt('Enter text:');
      if (text) setAnnotations(previous => [...previous, {
        id: `text-${Date.now()}`, pageNumber: currentPage, text, position: point,
        color: highlightColor, type: 'text',
      }]);
    }
  }

  function handleMouseMove(event: MouseEvent<HTMLCanvasElement>) {
    const points = gesture.current;
    const point = getPoint(event);
    if (!points || !point || !currentGeometry) return;
    const canvas = event.currentTarget;
    const ctx = canvas.getContext('2d');
    const last = points[points.length - 1];
    // Gesture points live outside React's batched updates; stored annotations never share this array.
    gesture.current = toolMode === 'highlight' ? [points[0], point] : [...points, point];
    if (!ctx) return;
    const { width, height, dpr } = currentGeometry;
    if (toolMode === 'highlight') {
      paintAnnotations(canvas, annotations, currentPage, highlightOpacity, dpr, focusPage, focusRegion);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = highlightFill(highlightColor, highlightOpacity);
      ctx.fillRect(Math.min(points[0].x, point.x) * width, Math.min(points[0].y, point.y) * height,
        Math.abs(point.x - points[0].x) * width, Math.abs(point.y - points[0].y) * height);
    } else {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.strokeStyle = highlightColor;
      ctx.lineWidth = toolMode === 'eraser' ? 20 : 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = toolMode === 'eraser' ? 'destination-out' : 'source-over';
      ctx.beginPath();
      ctx.moveTo(last.x * width, last.y * height);
      ctx.lineTo(point.x * width, point.y * height);
      ctx.stroke();
    }
    ctx.restore();
  }

  function handleMouseUp() {
    const points = gesture.current;
    gesture.current = null;
    if (!points?.length) return;
    if (toolMode === 'eraser') {
      setAnnotations(previous => previous.filter(annotation =>
        annotation.pageNumber !== currentPage || !intersectsEraser(annotation, points)));
      return;
    }
    if (toolMode === 'draw') {
      setAnnotations(previous => [...previous, {
        id: `drawing-${Date.now()}`, pageNumber: currentPage, text: '', position: points[0],
        color: highlightColor, type: 'drawing', points, strokeWidth: 2,
      }]);
    } else if (toolMode === 'highlight' && points.length >= 2) {
      const start = points[0];
      const end = points[points.length - 1];
      setAnnotations(previous => [...previous, {
        id: `highlight-${Date.now()}`, pageNumber: currentPage, text: '',
        position: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
        width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
        color: highlightColor, type: 'highlight',
      }]);
    }
  }

  return (
    <div className="relative">
      <canvas ref={canvasRef} style={{ display: 'block' }} aria-label={`PDF page ${currentPage}`} />
      <canvas
        ref={overlayRef}
        className="absolute top-0 left-0"
        aria-label="Page annotations"
        style={{ pointerEvents: toolMode === 'select' ? 'none' : 'auto' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      />
    </div>
  );
}
