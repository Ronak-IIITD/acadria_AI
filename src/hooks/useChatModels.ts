import { createContext, useEffect, useState } from 'react';
import { isOpenRouterModel, AiModel } from '../types';

export interface ChatModel {
  id: AiModel;
  name: string;
  description: string;
  is_local: boolean;
}

export const ChatModelsContext = createContext<ChatModel[]>([]);

function isChatModel(model: unknown): model is ChatModel {
  if (!model || typeof model !== 'object') return false;
  const { id, name, description, is_local } = model as Partial<ChatModel>;
  return !!id && (id === AiModel.LOCAL_QWEN ? is_local === true : isOpenRouterModel(id) && is_local === false)
    && typeof name === 'string' && !!name.trim()
    && typeof description === 'string' && !!description.trim();
}

export function useChatModels() {
  const [models, setModels] = useState<ChatModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const base = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';
    const timeout = window.setTimeout(() => {
      controller.abort();
      setError(true);
      setLoading(false);
    }, 10000);

    async function loadModels() {
      setLoading(true);
      setError(false);
      try {
        const response = await fetch(`${base}/api/models`, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Model discovery failed');
        const catalog: unknown = await response.json();
        if (!Array.isArray(catalog)) throw new Error('Invalid model catalog');
        if (!controller.signal.aborted) setModels(catalog.filter(isChatModel));
      } catch {
        if (!controller.signal.aborted) setError(true);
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
