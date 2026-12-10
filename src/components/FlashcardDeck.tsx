import React, { useState, useEffect, useEffectEvent } from 'react';
import Flashcard from './Flashcard';
import { Flashcard as FlashcardType, getDueFlashcards, getNewFlashcards, calculateStudyStats, calculateNextReview } from '@/domain/studyTypes';
import CloseIcon from './icons/CloseIcon';
import WorkspaceDialog from './WorkspaceDialog';

interface FlashcardDeckProps {
  cards: FlashcardType[];
  onUpdateCard: (card: FlashcardType) => void;
  onClose: () => void;
  documentTitle?: string;
}

function getSessionCardIds(cards: FlashcardType[]) {
  const dueCards = getDueFlashcards(cards);
  const dueIds = new Set(dueCards.map(card => card.id));
  const newCards = getNewFlashcards(cards).filter(card => !dueIds.has(card.id)).slice(0, 10);
  return [...dueCards, ...newCards].map(card => card.id);
}

export default function FlashcardDeck({ cards, onUpdateCard, onClose, documentTitle }: FlashcardDeckProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  // Keep the session order stable while ratings update the source cards.
  const [sessionCardIds, setSessionCardIds] = useState(() => getSessionCardIds(cards));
  const cardsById = new Map(cards.map(card => [card.id, card]));
  const studyCards = sessionCardIds.map(id => cardsById.get(id)).filter((card): card is FlashcardType => !!card);
  const [sessionStartTime] = useState(new Date());
  const [cardsReviewed, setCardsReviewed] = useState(0);
  const [sessionComplete, setSessionComplete] = useState(false);

  const handleRate = (updatedCard: FlashcardType, _quality: number) => {
    onUpdateCard(updatedCard);
    setCardsReviewed(prev => prev + 1);
    if (currentIndex < studyCards.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setShowAnswer(false);
    } else {
      setSessionComplete(true);
    }
  };
  const rateFromKeyboard = useEffectEvent((card: FlashcardType, quality: number) => {
    handleRate(calculateNextReview(card, quality), quality);
  });

  // Add keyboard navigation
  useEffect(() => {
    const currentCard = studyCards[currentIndex];
    
    const handleKeyDown = (event: KeyboardEvent) => {
      if (sessionComplete || !currentCard || event.defaultPrevented || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.closest('input, textarea, select, [contenteditable="true"]') ||
        ((event.key === 'Enter' || event.key === ' ') && target.closest('button, a'))
      )) return;

      switch (event.key) {
        case 'ArrowLeft':
          // Previous card
          if (currentIndex > 0) {
            setCurrentIndex(prev => prev - 1);
            setShowAnswer(false);
          }
          break;
        case 'ArrowRight':
          // Next card (only if answer is shown or skip)
          if (showAnswer && currentIndex < studyCards.length - 1) {
            setCurrentIndex(prev => prev + 1);
            setShowAnswer(false);
          }
          break;
        case 'ArrowUp':
        case ' ':
        case 'Enter':
          // Flip card
          event.preventDefault();
          setShowAnswer(prev => !prev);
          break;
        case 'ArrowDown':
          // Skip card
          if (currentIndex < studyCards.length - 1) {
            setCurrentIndex(prev => prev + 1);
            setShowAnswer(false);
          }
          break;
        case '0':
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
          // Quick rating (only when answer is shown)
          if (showAnswer && currentCard) {
            const quality = parseInt(event.key);
            rateFromKeyboard(currentCard, quality);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentIndex, showAnswer, sessionComplete, studyCards]);

  const currentCard = studyCards[currentIndex];
  const stats = calculateStudyStats(cards);

  const handleSkip = () => {
    if (currentIndex < studyCards.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setShowAnswer(false);
    } else {
      setSessionComplete(true);
    }
  };

  const handleRestart = () => {
    setSessionCardIds(getSessionCardIds(cards));
    setCurrentIndex(0);
    setShowAnswer(false);
    setCardsReviewed(0);
    setSessionComplete(false);
  };

  const progress = studyCards.length > 0 ? ((currentIndex + 1) / studyCards.length) * 100 : 0;
  const sessionDuration = Math.floor((new Date().getTime() - sessionStartTime.getTime()) / 60000);

  if (sessionComplete) {
    return (
      <WorkspaceDialog label="Study session complete" onClose={onClose}>
        <div className="workspace-dialog-panel bg-surface  rounded-lg shadow-xl p-8 max-w-md w-full">
          <div className="text-center">
            <div className="text-6xl mb-4">🎉</div>
            <h2 className="text-2xl font-bold text-primary  mb-4">
              Study Session Complete!
            </h2>
            
            <div className="space-y-3 mb-6">
              <div className="flex justify-between text-primary ">
                <span>Cards Reviewed:</span>
                <span className="font-semibold">{cardsReviewed}</span>
              </div>
              <div className="flex justify-between text-primary ">
                <span>Session Duration:</span>
                <span className="font-semibold">{sessionDuration} min</span>
              </div>
              <div className="flex justify-between text-primary ">
                <span>Total Cards:</span>
                <span className="font-semibold">{stats.totalCards}</span>
              </div>
              <div className="flex justify-between text-primary ">
                <span>Mastered:</span>
                <span className="font-semibold text-success ">
                  {stats.masteredCards}
                </span>
              </div>
              <div className="flex justify-between text-primary ">
                <span>Retention Rate:</span>
                <span className="font-semibold">{stats.retentionRate}%</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={handleRestart}
                className="flex-1 bg-action hover:bg-action-hover text-on-action font-semibold py-2 px-4 rounded-lg"
              >
                Study Again
              </button>
              <button
                onClick={onClose}
                className="flex-1 bg-sidebar  hover:bg-hover  text-primary  font-semibold py-2 px-4 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </WorkspaceDialog>
    );
  }

  if (studyCards.length === 0) {
    return (
      <WorkspaceDialog label="No cards to review" onClose={onClose}>
        <div className="workspace-dialog-panel bg-surface  rounded-lg shadow-xl p-8 max-w-md w-full text-center">
          <div className="text-6xl mb-4">📚</div>
          <h2 className="text-2xl font-bold text-primary  mb-4">
            No Cards to Review
          </h2>
          <p className="text-secondary  mb-6">
            You're all caught up! Come back later for your next review session.
          </p>
          <button
            onClick={onClose}
            className="bg-action hover:bg-action-hover text-on-action font-semibold py-2 px-6 rounded-lg"
          >
            Close
          </button>
        </div>
      </WorkspaceDialog>
    );
  }

  return (
    <WorkspaceDialog label="Flashcard study session" onClose={onClose}>
      <div className="workspace-dialog-panel bg-sidebar  rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6">
        {/* Header */}
        <div className="flex justify-between items-center mb-6">
          <div>
            <h2 className="text-xl font-bold text-primary ">
              {documentTitle || 'Flashcard Study Session'}
            </h2>
            <p className="text-sm text-secondary ">
              Card {currentIndex + 1} of {studyCards.length}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close study session"
            className="text-secondary hover:text-primary  "
          >
            <CloseIcon />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="mb-6">
          <div className="w-full bg-sidebar  rounded-full h-2">
            <div
              className="bg-action h-2 rounded-full transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Stats Bar */}
        <div className="grid grid-cols-4 gap-4 mb-6">
          <div className="bg-surface  rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-accent">{stats.totalCards}</div>
            <div className="text-xs text-secondary ">Total</div>
          </div>
          <div className="bg-surface  rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-warning">{stats.dueCards}</div>
            <div className="text-xs text-secondary ">Due</div>
          </div>
          <div className="bg-surface  rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-success">{stats.masteredCards}</div>
            <div className="text-xs text-secondary ">Mastered</div>
          </div>
          <div className="bg-surface  rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-accent">{stats.retentionRate}%</div>
            <div className="text-xs text-secondary ">Retention</div>
          </div>
        </div>

        {/* Flashcard */}
        {currentCard && (
          <Flashcard
            key={currentCard.id}
            card={currentCard}
            onRate={handleRate}
            onSkip={handleSkip}
            showAnswer={showAnswer}
            onToggleAnswer={() => setShowAnswer(!showAnswer)}
          />
        )}
      </div>
    </WorkspaceDialog>
  );
}
