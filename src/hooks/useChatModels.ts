import { createContext, useEffect, useState } from 'react';
import type { AiModel } from '../types';

export interface ChatModel {
  id: AiModel;
  name: string;
  description: string;
  is_local: boolean;
}

export const ChatModelsContext = createContext<ChatModel[]>([]);

const NON_CHAT_MODEL_IDS = new Set([
  'perplexity/pplx-decider-v1.3:free',
  'perplexity/pplx-decider-flash-v1.3:free',
]);

function isFreeChatModelId(id: unknown): id is string {
  if (typeof id !== 'string' || !id || id.length > 200 || /\s/.test(id)) return false;
  if (id.startsWith('ollama/')) return false;
  if (NON_CHAT_MODEL_IDS.has(id)) return false;
  return id === 'openrouter/free' || /^[A-Za-z0-9~._/-]+:free$/.test(id);
}

function isChatModel(model: unknown): model is ChatModel {
  if (!model || typeof model !== 'object') return false;
  const { id, name, description, is_local } = model as Partial<ChatModel>;
  return isFreeChatModelId(id) && is_local === false
    && typeof name === 'string' && !!name.trim()
    && typeof description === 'string' && !!description.trim();
}

export function useChatModels() {
  const [models, setModels] = useState<ChatModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const base = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';
    const timeout = window.setTimeout(() => {
      controller.abort();
      setError('Model discovery timed out. Please try again.');
      setLoading(false);
    }, 10000);

    async function loadModels() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`${base}/api/models`, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) {
          let message = 'Unable to load chat models.';
          try {
            const body = await response.json();
            if (typeof body?.detail?.message === 'string' && body.detail.message.trim()) {
              message = body.detail.message;
            }
          } catch {
            // Keep the generic message when the error body is not JSON.
          }
          throw new Error(message);
        }
        const catalog: unknown = await response.json();
        if (!Array.isArray(catalog)) throw new Error('Invalid model catalog');
        if (!controller.signal.aborted) setModels(catalog.filter(isChatModel));
      } catch (caught) {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error && caught.message ? caught.message : 'Unable to load chat models.');
        }
      } finally {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadModels();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  return { models, loading, error, retry: () => setAttempt(n => n + 1) };
}
