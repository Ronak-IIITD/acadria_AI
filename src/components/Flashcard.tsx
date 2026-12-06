import { useState } from 'react';
import { Flashcard as FlashcardType, calculateNextReview } from '@/domain/studyTypes';

interface FlashcardProps {
  card: FlashcardType;
  onRate: (card: FlashcardType, quality: number) => void;
  onSkip?: () => void;
  showAnswer: boolean;
  onToggleAnswer: () => void;
}

const QUALITY_LABELS = [
  { value: 0, label: 'Blackout', color: 'bg-error-action', description: 'Complete blackout' },
  { value: 1, label: 'Wrong', color: 'bg-error-action', description: 'Incorrect, but recognized' },
  { value: 2, label: 'Hard', color: 'bg-warning-action', description: 'Incorrect, seemed easy' },
  { value: 3, label: 'Good', color: 'bg-warning-action', description: 'Correct with difficulty' },
  { value: 4, label: 'Easy', color: 'bg-success-action', description: 'Correct with hesitation' },
  { value: 5, label: 'Perfect', color: 'bg-success-action', description: 'Perfect recall' },
];

export default function Flashcard({ card, onRate, onSkip, showAnswer, onToggleAnswer }: FlashcardProps) {
  const [selectedQuality, setSelectedQuality] = useState<number | null>(null);

  const handleRate = (quality: number) => {
    setSelectedQuality(quality);
    const updatedCard = calculateNextReview(card, quality);
    
    // Small delay for visual feedback
    setTimeout(() => {
      onRate(updatedCard, quality);
      setSelectedQuality(null);
    }, 300);
  };

  const formatDate = (date: Date) => {
    const now = new Date();
    const diffTime = new Date(date).getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Tomorrow';
    if (diffDays > 1) return `In ${diffDays} days`;
    return 'Overdue';
  };

  return (
    <div className="workspace-flashcard w-full max-w-2xl mx-auto">
      <div className="min-h-[320px]">
        <div
          className="relative w-full"
          onClick={!showAnswer ? onToggleAnswer : undefined}
        >
          {/* Front of Card */}
          <div 
            className="w-full bg-surface  rounded-lg p-8 min-h-[320px] flex flex-col justify-center items-center"
            hidden={showAnswer}
            style={{ display: showAnswer ? 'none' : undefined }}
          >
            <div className="text-center">
              <div className="text-secondary  text-sm mb-4">Question</div>
              <h2 className="text-2xl font-semibold text-primary  mb-6">
                {card.front}
              </h2>
              <div className="text-secondary  text-sm mt-8">
                Click to reveal answer
              </div>
            </div>
          </div>

          {/* Back of Card */}
          <div 
            className="w-full bg-surface  rounded-lg p-8 min-h-[320px] flex flex-col justify-center"
            hidden={!showAnswer}
            style={{ display: showAnswer ? undefined : 'none' }}
          >
            <div className="w-full">
              <div className="text-secondary  text-sm mb-2">Question</div>
              <p className="text-lg text-primary  mb-6">
                {card.front}
              </p>
              
              <div className="border-t border-default  pt-6">
                <div className="text-secondary  text-sm mb-2">Answer</div>
                <p className="text-xl text-primary  whitespace-pre-wrap">
                  {card.back}
                </p>
              </div>
              
              {/* Card Stats */}
              {card.repetitions > 0 && (
                <div className="mt-6 pt-4 border-t border-default  flex justify-between text-sm text-secondary ">
                  <span>Reviews: {card.repetitions}</span>
                  <span>Ease: {card.easeFactor.toFixed(2)}</span>
                  <span>Next: {formatDate(card.nextReviewDate)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Rating Buttons */}
      {showAnswer && (
        <div className="mt-6">
          <p className="text-center text-sm text-secondary  mb-3">
            How well did you remember this?
          </p>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {QUALITY_LABELS.map((option) => (
              <button
                key={option.value}
                onClick={() => handleRate(option.value)}
                disabled={selectedQuality !== null}
                className={`${option.color} hover:opacity-90 text-on-action font-semibold py-3 px-2 rounded-lg transition-all ${
                  selectedQuality === option.value ? 'ring-4 ring-accent scale-105' : ''
                } disabled:opacity-50`}
                title={option.description}
              >
                {option.label}
              </button>
            ))}
          </div>
          
          {/* Skip Button */}
          {onSkip && (
            <div className="flex justify-center mt-4">
              <button
                onClick={onSkip}
                className="text-secondary  hover:text-primary  text-sm"
              >
                Skip this card
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tags */}
      {card.tags && card.tags.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 justify-center">
          {card.tags.map((tag, index) => (
            <span
              key={index}
              className="bg-selected  text-accent  text-xs px-3 py-1 rounded-full"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
