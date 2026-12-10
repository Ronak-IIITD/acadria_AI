import { useEffect, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { StudyFile } from '../../types';
import { useHighlights } from '../../hooks/useHighlights';
import type { Annotation, ToolMode } from './annotations';

interface SelectionOptions {
  file: StudyFile;
  currentPage: number;
  toolMode: ToolMode;
  highlightColor: string;
  containerRef: RefObject<HTMLElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  setAnnotations: Dispatch<SetStateAction<Annotation[]>>;
  onAskAboutSelection: (text: string) => void;
}

export function usePdfSelection({
  file, currentPage, toolMode, highlightColor, containerRef, canvasRef, setAnnotations, onAskAboutSelection,
}: SelectionOptions) {
  const [selectedText, setSelectedText] = useState('');
  const { createHighlight } = useHighlights(file.id);

  useEffect(() => {
    function handleSelection() {
      const selection = window.getSelection();
      const insideDocument = selection?.anchorNode && containerRef.current?.contains(selection.anchorNode);
      setSelectedText(toolMode === 'select' && selection && insideDocument ? selection.toString().trim() : '');
    }
    // Selection is native document behavior, including keyboard selection, not a clickable region.
    document.addEventListener('selectionchange', handleSelection);
    return () => document.removeEventListener('selectionchange', handleSelection);
  }, [containerRef, toolMode]);

  function clearSelection() {
    setSelectedText('');
    window.getSelection()?.removeAllRanges();
  }

  function askAboutSelection() {
    if (!selectedText) return;
    onAskAboutSelection(`Regarding "${file.name}": ${selectedText}`);
    clearSelection();
  }

  async function highlightSelection() {
    if (!selectedText) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const rects = selection.getRangeAt(0).getClientRects();
    const canvas = canvasRef.current;
    const canvasRect = canvas?.getBoundingClientRect();
    if (!rects.length || !canvas || !canvasRect) return;
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.width / dpr;
    const displayHeight = canvas.height / dpr;
    if (displayWidth <= 0 || displayHeight <= 0) return;
    const additions: Annotation[] = [];
    Array.from(rects).forEach((rect, index) => {
      const x = (rect.left - canvasRect.left) / displayWidth;
      const y = (rect.top - canvasRect.top) / displayHeight;
      const width = rect.width / displayWidth;
      const height = rect.height / displayHeight;
      if (x >= 0 && y >= 0 && x + width <= 1 && y + height <= 1) {
        additions.push({
          id: `highlight-${Date.now()}-${index}`, pageNumber: currentPage, text: selectedText,
          position: { x, y }, width, height, color: highlightColor, type: 'highlight',
        });
      }
    });
    setAnnotations(previous => [...previous, ...additions]);
    // Clear only this initiating selection, never a newer file's selection after the save.
    selection.removeAllRanges();
    setSelectedText('');
    try {
      await createHighlight({
        documentId: file.id, content: selectedText, color: highlightColor, pageNumber: currentPage,
      });
    } catch (error) {
      console.error('Failed to save highlight to Convex:', error);
    }
  }

  return { selectedText, clearSelection, askAboutSelection, highlightSelection };
}
