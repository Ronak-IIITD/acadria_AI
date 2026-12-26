import {
  ChevronLeft, ChevronRight, ZoomIn, ZoomOut, MousePointer2, Pencil,
  Highlighter, Type, Eraser, X, Maximize2, Minimize2, RotateCw, RotateCcw,
} from 'lucide-react';
import type { ToolMode } from './annotations';

export const ZOOM_LEVELS = [10, 25, 50, 75, 100, 125, 150, 175, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800];

interface PdfToolbarProps {
  isPdf: boolean;
  name: string;
  onClose: () => void;
  isInline: boolean;
  isSplitView: boolean;
  onToggleSplitView?: () => void;
  currentPage: number;
  numPages: number;
  onPageChange: (page: number) => void;
  scale: number | null;
  zoomStep: (direction: number) => void;
  rotation: number;
  onRotate: (delta: number) => void;
  onScaleChange: (scale: number | null) => void;
  toolMode: ToolMode;
  canEdit: boolean;
  onToolChange: (tool: ToolMode) => void;
  highlightColor: string;
  onColorChange: (color: string) => void;
  highlightOpacity: number;
  onOpacityChange: (opacity: number) => void;
  onClear: () => void;
}

export default function PdfToolbar({
  name, isPdf, onClose, isInline, isSplitView, onToggleSplitView, currentPage, numPages,
  onPageChange, scale, zoomStep, onScaleChange, toolMode, canEdit, onToolChange, highlightColor,
  onColorChange, highlightOpacity, onOpacityChange, onClear, rotation, onRotate,
}: PdfToolbarProps) {
  function changePage(value: string) {
    const page = Number(value);
    if (numPages < 1 || !Number.isFinite(page)) return;
    onPageChange(Math.min(numPages, Math.max(1, Math.round(page))));
  }

  function pageCounter(label: string) {
    return (
      <div className="flex items-center gap-1 px-2 py-1">
        <input type="number" aria-label={label} min={1} max={numPages} value={currentPage}
          disabled={numPages < 1} onChange={event => changePage(event.target.value)}
          className="w-12 bg-transparent text-center text-sm font-semibold appearance-none"
          style={{ color: 'var(--color-text-primary)' }} />
        <span className="text-xs font-medium" style={{ color: 'var(--color-text-secondary)' }}>/ {numPages}</span>
      </div>
    );
  }

  return (
    <div className="reader-toolbar flex items-center justify-between px-4 py-2.5 border-b border-default flex-shrink-0"
      style={{ background: 'var(--color-bg-elevated)' }}>
      <div className="flex items-center gap-3 flex-shrink-0">
        <h2 title={name} className="text-sm font-bold truncate max-w-[150px] md:max-w-[200px]" style={{ color: 'var(--color-text-primary)' }}>{name}</h2>
        <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-hover transition-colors"
          title="Close (Esc)" aria-label="Close document">
          <X className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} />
        </button>
      </div>
      <div className="flex items-center gap-1 overflow-x-auto">
        {isInline && onToggleSplitView && (
          <button type="button" onClick={onToggleSplitView}
            className="h-8 px-3 flex items-center gap-2 rounded-xl border transition-colors hover:bg-hover active:bg-hover"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)', color: 'var(--color-text-primary)' }}
            title={isSplitView ? 'Exit split view' : 'Split view'}>
            {isSplitView ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="text-xs font-medium hidden sm:inline">{isSplitView ? 'Exit Split' : 'Split'}</span>
          </button>
        )}
        {isPdf && <>
        <div className="hidden sm:flex items-center overflow-hidden rounded-xl border"
          style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)' }}>
          <button type="button" onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={numPages < 1 || currentPage <= 1}
            className="h-8 w-8 flex items-center justify-center transition-colors border-r hover:bg-hover active:bg-hover disabled:opacity-30 disabled:hover:bg-transparent"
            style={{ borderColor: 'var(--color-border-light)' }} title="Previous (←)">
            <ChevronLeft className="w-4 h-4" />
          </button>
          {pageCounter('Page number')}
          <button type="button" onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
            disabled={numPages < 1 || currentPage >= numPages}
            className="h-8 w-8 flex items-center justify-center transition-colors border-l hover:bg-hover active:bg-hover disabled:opacity-30 disabled:hover:bg-transparent"
            style={{ borderColor: 'var(--color-border-light)' }} title="Next (→)">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="flex sm:hidden items-center gap-2">
          <button type="button" onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={numPages < 1 || currentPage <= 1}
            className="h-8 w-8 flex items-center justify-center rounded-lg border transition-colors hover:bg-hover active:bg-hover disabled:opacity-30 disabled:hover:bg-transparent"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)', color: 'var(--color-text-primary)' }}
            title="Previous">
            <ChevronLeft className="w-4 h-4" />
          </button>
          {pageCounter('Go to page')}
          <button type="button" onClick={() => onPageChange(Math.min(numPages, currentPage + 1))}
            disabled={numPages < 1 || currentPage >= numPages}
            className="h-8 w-8 flex items-center justify-center rounded-lg border transition-colors hover:bg-hover active:bg-hover disabled:opacity-30 disabled:hover:bg-transparent"
            style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)', color: 'var(--color-text-primary)' }}
            title="Next">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center overflow-hidden rounded-xl border"
          style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)' }}>
          <button type="button" onClick={() => zoomStep(-1)}
            className="h-8 w-8 flex items-center justify-center transition-colors border-r hover:bg-hover active:bg-hover"
            style={{ borderColor: 'var(--color-border-light)', color: 'var(--color-text-primary)' }} title="Zoom out (-)">
            <ZoomOut className="w-4 h-4" />
          </button>
          <select aria-label="Zoom" value={scale === null ? 'fit' : Math.round(scale * 100)}
            onChange={event => {
              if (event.target.value === 'fit') return onScaleChange(null);
              const percent = Number(event.target.value);
              if (ZOOM_LEVELS.includes(percent)) onScaleChange(percent / 100);
            }}
            className="bg-transparent px-2 text-sm font-semibold cursor-pointer" style={{ color: 'var(--color-text-primary)' }}>
            <option value="fit">Fit width</option>
            {ZOOM_LEVELS.map(level => (
              <option key={level} value={level.toString()}>{level}%</option>
            ))}
          </select>
          <button type="button" onClick={() => zoomStep(1)}
            className="h-8 w-8 flex items-center justify-center transition-colors border-l hover:bg-hover active:bg-hover"
            style={{ borderColor: 'var(--color-border-light)', color: 'var(--color-text-primary)' }} title="Zoom in (+)">
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
        <div className="flex shrink-0 items-center rounded-xl border border-default bg-surface">
          <button type="button" disabled={!numPages} aria-label="Rotate counterclockwise"
            title="Rotate counterclockwise (Shift+R)" onClick={() => onRotate(-90)}
            className="grid size-8 place-items-center rounded-xl hover:bg-hover disabled:opacity-30">
            <RotateCcw className="size-4" />
          </button>
          <span aria-live="polite" className="w-8 text-center text-xs tabular-nums">{rotation}°</span>
          <button type="button" disabled={!numPages} aria-label="Rotate clockwise"
            title="Rotate clockwise (R)" onClick={() => onRotate(90)}
            className="grid size-8 place-items-center rounded-xl hover:bg-hover disabled:opacity-30">
            <RotateCw className="size-4" />
          </button>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1 rounded-xl border px-1"
          style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)' }}>
          {([
            { id: 'select', icon: <MousePointer2 className="w-4 h-4" />, label: 'Select' },
            { id: 'draw', icon: <Pencil className="w-4 h-4" />, label: 'Draw' },
            { id: 'highlight', icon: <Highlighter className="w-4 h-4" />, label: 'Highlight' },
            { id: 'text', icon: <Type className="w-4 h-4" />, label: 'Text' },
            { id: 'eraser', icon: <Eraser className="w-4 h-4" />, label: 'Eraser' },
          ] as const).map(tool => (
            <button key={tool.id} type="button" onClick={() => onToolChange(tool.id)}
              disabled={!canEdit && tool.id !== 'select'}
              className={`h-8 w-8 flex items-center justify-center rounded-lg transition-colors enabled:hover:bg-hover disabled:opacity-40 ${toolMode === tool.id ? 'bg-selected shadow-inner' : ''}`}
              style={{ color: toolMode === tool.id ? 'var(--color-action)' : 'var(--color-text-primary)' }}
              aria-pressed={toolMode === tool.id} title={tool.label}>
              {tool.icon}
            </button>
          ))}
          <label className={`relative h-8 w-8 flex items-center justify-center rounded-lg transition-colors ${canEdit ? 'hover:bg-hover cursor-pointer' : 'opacity-40'}`} title="Highlight color">
            <input disabled={!canEdit} type="color" aria-label="Highlight color" value={highlightColor} onChange={event => onColorChange(event.target.value)}
              className="absolute opacity-0 w-0 h-0" />
            <div className="w-4 h-4 rounded-full border-2" style={{ backgroundColor: highlightColor, borderColor: 'var(--color-border-light)' }} />
          </label>
          {toolMode === 'highlight' && (
            <div className="flex items-center gap-2 px-2 border-l" style={{ borderColor: 'var(--color-border-light)' }}>
              <input type="range" aria-label="Highlight opacity" min="10" max="80" step="5" value={highlightOpacity * 100}
                onChange={event => onOpacityChange(parseInt(event.target.value) / 100)}
                className="w-16 h-1 rounded-lg appearance-none cursor-pointer"
                style={{ background: `linear-gradient(to right, ${highlightColor}33 0%, ${highlightColor} 100%)` }}
                title={`Opacity: ${Math.round(highlightOpacity * 100)}%`} />
            </div>
          )}
        </div>
        <button type="button" onClick={onClear} disabled={!canEdit}
          className="rounded-xl border px-4 py-2 text-xs font-semibold transition-colors enabled:hover:bg-hover disabled:opacity-40"
          style={{ background: 'var(--color-bg-secondary)', borderColor: 'var(--color-border-light)' }} title="Clear">
          Clear
        </button>
        </>}
      </div>
    </div>
  );
}
