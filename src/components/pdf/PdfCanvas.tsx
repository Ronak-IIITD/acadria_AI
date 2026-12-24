import './textLayer.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, RefObject } from 'react';
import type { PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import { highlightFill, intersectsEraser, pageBox, paintAnnotations } from './annotations';
import type { Annotation, AnnotationEdit, FocusRegion, Point, ToolMode } from './annotations';
import { markMatch, type SearchHit } from './pdfText';

interface PdfCanvasProps {
  pdfDocument?: PDFDocumentProxy;
  currentPage: number;
  rotation: number;
  scale: number;
  fitWidth: number;
  onFitScale: (scale: number) => void;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  annotations: Annotation[];
  edit: (changes: AnnotationEdit) => void;
  toolMode: ToolMode;
  highlightColor: string;
  highlightOpacity: number;
  focusPage?: number;
  focusRegion?: FocusRegion;
  searchHit?: SearchHit;
}

export default function PdfCanvas({
  pdfDocument, currentPage, rotation, scale, fitWidth, onFitScale, canvasRef, annotations, edit,
  toolMode, highlightColor, highlightOpacity, focusPage, focusRegion, searchHit,
}: PdfCanvasProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [layerError, setLayerError] = useState(false);
  const [textLayerReady, setTextLayerReady] = useState<TextLayer>();
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<Point[] | null>(null);
  const [geometry, setGeometry] = useState<{
    document: PDFDocumentProxy; page: number; scale: number; fitWidth: number;
    width: number; height: number; dpr: number; fitHeight: boolean;
  } | null>(null);
  const sideways = rotation === 90 || rotation === 270;
  const fitHeight = !!fitWidth && sideways;
  const currentGeometry = geometry && geometry.document === pdfDocument && geometry.page === currentPage &&
    geometry.scale === scale && geometry.fitWidth === fitWidth && geometry.fitHeight === fitHeight ? geometry : null;

  useEffect(() => {
    if (!pdfDocument || currentPage < 1 || currentPage > pdfDocument.numPages) return;
    let disposed = false;
    let renderTask: RenderTask | undefined;
    let textLayer: TextLayer | undefined;
    const container = layerRef.current;
    setLayerError(false);
    setTextLayerReady(undefined);
    async function render() {
      try {
        const page = await pdfDocument!.getPage(currentPage);
        if (disposed) return;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d', { alpha: false });
        if (!canvas || !context) return;
        const dimension = fitHeight ? 'height' : 'width';
        const zoom = fitWidth ? Math.min(8, fitWidth / page.getViewport({ scale: 1 })[dimension]) : scale;
        if (fitWidth) onFitScale(zoom);
        const viewport = page.getViewport({ scale: zoom });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = viewport.width * dpr;
        canvas.height = viewport.height * dpr;
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        context.scale(dpr, dpr);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        setGeometry({ document: pdfDocument!, page: currentPage, scale, fitWidth, fitHeight,
          width: viewport.width, height: viewport.height, dpr });
        renderTask = page.render({ canvas, canvasContext: context, viewport });
        await renderTask.promise;
        if (disposed || !container) return;
        try {
          const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
          if (disposed) return;
          container.style.setProperty('--total-scale-factor', String(zoom * page.userUnit));
          textLayer = new pdfjs.TextLayer({
            container, viewport, textContentSource: page.streamTextContent(),
          });
          await textLayer.render();
          if (!disposed) setTextLayerReady(textLayer);
        } catch {
          if (!disposed) setLayerError(true);
        }
      } catch (error) {
        if (disposed || (error instanceof Error && error.name === 'RenderingCancelledException')) return;
        console.error('Error rendering page:', error);
      }
    }
    void render();
    return () => {
      disposed = true;
      renderTask?.cancel();
      textLayer?.cancel();
      container?.replaceChildren();
    };
  }, [pdfDocument, currentPage, scale, fitWidth, fitHeight, onFitScale, canvasRef]);

  useEffect(() => {
    if (textLayerReady && layerRef.current && searchHit?.page === currentPage) {
      return markMatch(layerRef.current, searchHit);
    }
  }, [textLayerReady, searchHit, currentPage]);

  useLayoutEffect(() => {
    gesture.current = null;
  }, [pdfDocument, currentPage, scale, fitWidth, toolMode, rotation]);

  useLayoutEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const { width = 0, height = 0, dpr = 1 } = currentGeometry ?? {};
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    paintAnnotations(canvas, annotations, currentPage, highlightOpacity, dpr, focusPage, focusRegion);
  }, [currentGeometry, annotations, currentPage, highlightOpacity, focusPage, focusRegion, toolMode, rotation]);

  function getPoint(event: MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!currentGeometry || rect.width <= 0 || rect.height <= 0) return null;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
    return pageBox(rotation, x, y).position;
  }

  function handleMouseDown(event: MouseEvent<HTMLCanvasElement>) {
    const point = getPoint(event);
    if (!point) return;
    if (toolMode === 'draw' || toolMode === 'eraser' || toolMode === 'highlight') {
      gesture.current = [point];
    } else if (toolMode === 'text') {
      const text = prompt('Enter text:');
      if (text) edit({ add: {
        id: crypto.randomUUID(), pageNumber: currentPage, text, position: point,
        color: highlightColor, type: 'text',
      } });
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
      edit({ remove: annotations.filter(annotation =>
        intersectsEraser(annotation, points)).map(annotation => annotation.id) });
      return;
    }
    if (toolMode === 'draw') {
      edit({ add: {
        id: crypto.randomUUID(), pageNumber: currentPage, text: '', position: points[0],
        color: highlightColor, type: 'drawing', points, strokeWidth: 2,
      } });
    } else if (toolMode === 'highlight' && points.length >= 2) {
      const start = points[0];
      const end = points[points.length - 1];
      edit({ add: {
        id: crypto.randomUUID(), pageNumber: currentPage, text: '',
        position: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
        width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
        color: highlightColor, type: 'highlight',
      } });
    }
  }

  // Keep the PDF.js viewport and all overlays in the original page coordinate system.
  return (
    <>
      <div className="grid place-items-center overflow-clip" style={{
        width: sideways ? geometry?.height : geometry?.width,
        height: sideways ? geometry?.width : geometry?.height,
        gridTemplateColumns: '100%', gridTemplateRows: '100%',
      }}>
        <div className="relative" style={{
          width: geometry?.width, height: geometry?.height, transform: `rotate(${rotation}deg)`,
        }}>
          <canvas ref={canvasRef} style={{ display: 'block' }} aria-label={`PDF page ${currentPage}`} />
          <div ref={layerRef} className="pdf-text-layer" hidden={toolMode !== 'select'} />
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
      </div>
      {layerError && <p role="alert" className="p-2 text-error">Text selection is unavailable on this page.</p>}
    </>
  );
}
