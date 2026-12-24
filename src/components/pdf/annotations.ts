export interface Point { x: number; y: number }

export interface AnnotationEdit { add?: Annotation; remove?: string[] }
export interface AnnotationRect { position: Point; width: number; height: number }

export interface Annotation {
  id: string;
  pageNumber: number;
  text: string;
  position: Point;
  width?: number;
  height?: number;
  color: string;
  type: 'highlight' | 'text' | 'drawing';
  strokeWidth?: number;
  points?: Point[];
  rects?: AnnotationRect[];
}

export type ToolMode = 'select' | 'highlight' | 'text' | 'draw' | 'eraser';
export interface FocusRegion {
  bbox: [number, number, number, number];
  pageSize: [number, number];
}

export function highlightFill(color: string, opacity: number) {
  const hex = color.replace('#', '');
  return `rgba(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)}, ${opacity})`;
}

export function paintAnnotations(
  canvas: HTMLCanvasElement, annotations: Annotation[], currentPage: number,
  opacity: number, dpr: number, focusPage?: number, focusRegion?: FocusRegion,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(dpr, dpr);
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;
  for (const annotation of annotations) {
    if (annotation.pageNumber !== currentPage) continue;
    if (annotation.type === 'highlight' && annotation.width && annotation.height) {
      ctx.fillStyle = highlightFill(annotation.color, opacity);
      for (const rect of annotation.rects ?? [annotation]) {
        ctx.fillRect(rect.position.x * width, rect.position.y * height, rect.width! * width, rect.height! * height);
      }
    } else if (annotation.type === 'drawing' && annotation.points) {
      ctx.strokeStyle = annotation.color;
      ctx.lineWidth = annotation.strokeWidth || 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      annotation.points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x * width, point.y * height);
        else ctx.lineTo(point.x * width, point.y * height);
      });
      ctx.stroke();
    } else if (annotation.type === 'text') {
      ctx.fillStyle = annotation.color;
      ctx.font = '16px Inter, sans-serif';
      ctx.fillText(annotation.text, annotation.position.x * width, annotation.position.y * height);
    }
  }
  if (focusRegion && focusPage === currentPage && focusRegion.pageSize[0] > 0 && focusRegion.pageSize[1] > 0) {
    const [x0, y0, x1, y1] = focusRegion.bbox;
    const [pageWidth, pageHeight] = focusRegion.pageSize;
    const colors = getComputedStyle(document.documentElement);
    ctx.fillStyle = colors.getPropertyValue('--color-paper-citation-fill').trim();
    ctx.strokeStyle = colors.getPropertyValue('--color-paper-citation-edge').trim();
    ctx.lineWidth = 2;
    const rect = [(x0 / pageWidth) * width, (y0 / pageHeight) * height,
      ((x1 - x0) / pageWidth) * width, ((y1 - y0) / pageHeight) * height] as const;
    ctx.fillRect(...rect);
    ctx.strokeRect(...rect);
  }
  ctx.restore();
}

export function intersectsEraser(annotation: Annotation, points: Point[]) {
  const radius = 0.02;
  if (annotation.type === 'drawing' && annotation.points) {
    return annotation.points.some(point => points.some(eraser =>
      Math.hypot(point.x - eraser.x, point.y - eraser.y) < radius));
  }
  if (annotation.type === 'highlight' && annotation.width && annotation.height) {
    return (annotation.rects ?? [annotation]).some(rect => points.some(point =>
      point.x >= rect.position.x && point.x <= rect.position.x + rect.width! &&
      point.y >= rect.position.y && point.y <= rect.position.y + rect.height!));
  }
  if (annotation.type === 'text') {
    return points.some(point => Math.hypot(point.x - annotation.position.x, point.y - annotation.position.y) < radius * 2);
  }
  return false;
}

// Invert the reader's clockwise turn in normalized coordinates. Points are zero-size boxes.
export function pageBox(rotation: number, x: number, y: number, width = 0, height = 0): AnnotationRect {
  const right = Math.max(0, 1 - x - width);
  const bottom = Math.max(0, 1 - y - height);
  switch (rotation) {
    case 90: return { position: { x: y, y: right }, width: height, height: width };
    case 180: return { position: { x: right, y: bottom }, width, height };
    case 270: return { position: { x: bottom, y: x }, width: height, height: width };
    default: return { position: { x, y }, width, height };
  }
}
