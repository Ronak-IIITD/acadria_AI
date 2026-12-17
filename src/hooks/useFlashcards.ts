import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { Flashcard } from '../domain/studyTypes';
import { flashcardKey } from '../lib/studyStorage';

type Decks = Record<string, Flashcard[]>;

function readDecks(key: string | null): Decks | null {
  if (!key) return {};
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
    return Object.fromEntries(Object.entries(saved).map(([id, cards]) => {
      if (!Array.isArray(cards)) throw new Error('Invalid deck');
      return [id, cards.map(card => {
        if (card.documentId !== id || typeof card.front !== 'string' || typeof card.back !== 'string') {
          throw new Error('Invalid flashcard');
        }
        return {
          ...card,
          created: new Date(card.created),
          lastReviewed: card.lastReviewed ? new Date(card.lastReviewed) : undefined,
          nextReviewDate: new Date(card.nextReviewDate),
        };
      })];
    }));
  } catch {
    return null;
  }
}

function initialState(key: string | null) {
  const saved = readDecks(key);
  return { key, cards: saved ?? {}, readable: saved !== null, dirty: false };
}

export function useFlashcards(owner?: string | null) {
  // Never import the unscoped legacy cache. Its owner cannot be established.
  const key = owner ? flashcardKey(owner) : null;
  const [state, setState] = useState(() => initialState(key));
  const [saveFailed, setSaveFailed] = useState(false);
  if (state.key !== key) {
    setState(initialState(key));
    setSaveFailed(false);
  }

  const setCards: Dispatch<SetStateAction<Decks>> = update => {
    setState(prev => {
      if (prev.key !== key) return prev;
      return { ...prev, dirty: true, cards: typeof update === 'function' ? update(prev.cards) : update };
    });
  };

  useEffect(() => {
    if (!key || state.key !== key || !state.dirty || !state.readable) return;
    try {
      localStorage.setItem(key, JSON.stringify(state.cards));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [key, state]);

  const warning = !state.readable || saveFailed
    ? 'Flashcard changes could not be saved. Check browser storage before closing this tab.'
    : null;
  return [state.cards, setCards, warning] as const;
}
