import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { StudyFile } from '../../types';
import type { AnnotationEdit, AnnotationRect, ToolMode } from './annotations';
import { pageBox } from './annotations';

interface SelectionOptions {
  file: StudyFile;
  currentPage: number;
  rotation: number;
  toolMode: ToolMode;
  highlightColor: string;
  containerRef: RefObject<HTMLElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  edit: (changes: AnnotationEdit) => void;
  onAskAboutSelection: (text: string) => void;
}

export function usePdfSelection({
  file, currentPage, rotation, toolMode, highlightColor, containerRef, canvasRef, edit, onAskAboutSelection,
}: SelectionOptions) {
  const [selectedText, setSelectedText] = useState('');

  useEffect(() => {
    setSelectedText('');
    function handleSelection() {
      const selection = window.getSelection();
      const insideDocument = selection?.anchorNode && containerRef.current?.contains(selection.anchorNode);
      setSelectedText(toolMode === 'select' && selection && insideDocument ? selection.toString().trim() : '');
    }
    // Selection is native document behavior, including keyboard selection, not a clickable region.
    document.addEventListener('selectionchange', handleSelection);
    return () => document.removeEventListener('selectionchange', handleSelection);
  }, [containerRef, toolMode, currentPage]);

  function clearSelection() {
    setSelectedText('');
    window.getSelection()?.removeAllRanges();
  }

  function askAboutSelection() {
    if (!selectedText) return;
    onAskAboutSelection(`Regarding "${file.name}": ${selectedText}`);
    clearSelection();
  }

  function highlightSelection() {
    if (!selectedText) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const rects = selection.getRangeAt(0).getClientRects();
    const canvas = canvasRef.current;
    const canvasRect = canvas?.getBoundingClientRect();
    if (!rects.length || !canvas || !canvasRect) return;
    if (!canvasRect.width || !canvasRect.height) return;
    const boxes: AnnotationRect[] = [];
    for (const rect of Array.from(rects)) {
      const x = Math.max(0, (rect.left - canvasRect.left) / canvasRect.width);
      const y = Math.max(0, (rect.top - canvasRect.top) / canvasRect.height);
      const width = Math.min(1 - x, (rect.width + Math.min(0, rect.left - canvasRect.left)) / canvasRect.width);
      const height = Math.min(1 - y, (rect.height + Math.min(0, rect.top - canvasRect.top)) / canvasRect.height);
      if (width > 0 && height > 0) boxes.push(pageBox(rotation, x, y, width, height));
    }
    if (!boxes.length) return;
    clearSelection();
    edit({ add: {
      id: crypto.randomUUID(), pageNumber: currentPage, text: selectedText, ...boxes[0],
      rects: boxes, type: 'highlight', color: highlightColor,
    } });
  }

  return { selectedText, clearSelection, askAboutSelection, highlightSelection };
}
