import React, { useId, useState } from 'react';
import { Flashcard } from '@/domain/studyTypes';
import { generateFlashcards } from '../services/studyToolsService';
import SparklesIcon from './icons/SparklesIcon';
import CloseIcon from './icons/CloseIcon';
import WorkspaceDialog from './WorkspaceDialog';

interface FlashcardGeneratorProps {
  documentContent: string;
  documentId: string;
  documentTitle: string;
  onGenerate: (flashcards: Flashcard[]) => void;
  onClose: () => void;
}

export default function FlashcardGenerator({
  documentContent,
  documentId,
  documentTitle,
  onGenerate,
  onClose,
}: FlashcardGeneratorProps) {
  const [cardCount, setCardCount] = useState(10);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const countId = useId();

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);

    try {
      const flashcards = await generateFlashcards(documentId, cardCount);
      onGenerate(flashcards);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate flashcards');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <WorkspaceDialog label="Generate flashcards" onClose={onClose}>
      <div className="workspace-dialog-panel bg-surface  rounded-lg shadow-xl p-6 max-w-md w-full">
        {/* Header */}
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl font-bold text-primary  flex items-center gap-2">
            <SparklesIcon className="w-6 h-6 text-accent" />
            Generate Flashcards
          </h2>
          <button
            onClick={onClose}
            aria-label="Close flashcard generator"
            className="text-secondary hover:text-primary  "
          >
            <CloseIcon />
          </button>
        </div>

        <p className="text-secondary  mb-6">
          AI will generate flashcards from <strong>{documentTitle}</strong> to help you study.
        </p>

        {/* Card Count Selector */}
        <fieldset className="mb-6">
          <legend className="block text-sm font-medium text-primary  mb-2">
            Number of flashcards
          </legend>
          <div className="flex gap-2">
            {[5, 10, 15, 20].map((count) => (
              <button
                key={count}
                 onClick={() => setCardCount(count)}
                 aria-pressed={cardCount === count}
                className={`flex-1 py-2 px-4 rounded-lg font-semibold transition-colors ${
                  cardCount === count
                    ? 'bg-action text-on-action'
                    : 'bg-sidebar  text-primary  hover:bg-hover '
                }`}
              >
                {count}
              </button>
            ))}
          </div>
        </fieldset>

        {/* Custom Count Input */}
        <div className="mb-6">
          <label htmlFor={countId} className="block text-sm font-medium text-primary  mb-2">
            Or enter custom count
          </label>
          <input
            type="number"
            id={countId}
            min="1"
            max="50"
            value={cardCount}
            onChange={(e) => setCardCount(Math.min(50, Math.max(1, parseInt(e.target.value) || 10)))}
            className="w-full px-4 py-2 border border-control  rounded-lg bg-surface  text-primary  focus:ring-2 focus:ring-accent focus:border-transparent"
          />
        </div>

        {/* Error Message */}
        {error && (
          <div role="alert" className="mb-4 p-3 bg-error-soft  border border-error  rounded-lg">
            <p className="text-sm text-error ">{error}</p>
          </div>
        )}

        {/* Info */}
        <div className="mb-6 p-3 bg-selected  border border-accent  rounded-lg">
          <p className="text-xs text-accent ">
            💡 AI will extract key concepts and create question-answer pairs using spaced repetition algorithm.
          </p>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2 bg-sidebar  hover:bg-hover  text-primary  font-semibold rounded-lg"
            disabled={isGenerating}
          >
            Cancel
          </button>
          <button
            onClick={handleGenerate}
            disabled={isGenerating}
            className="flex-1 px-4 py-2 bg-action hover:bg-action-hover text-on-action font-semibold rounded-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isGenerating ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-default"></div>
                Generating...
              </>
            ) : (
              <>
                <SparklesIcon className="w-4 h-4" />
                Generate
              </>
            )}
          </button>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
