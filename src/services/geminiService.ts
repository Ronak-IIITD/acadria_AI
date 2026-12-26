import type { StudyFile, ChatMessage, ContentBlock, SourceReference } from '../types';
import { getClerkToken } from '../lib/clerkToken';
import type { ChatStyleSettings } from '../lib/chatStyle';

type ClerkWindow = Window & {
  Clerk?: { session?: { user?: { id: string }; getToken: NonNullable<Parameters<typeof getClerkToken>[0]> } | null };
};

const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const token = await getClerkToken();
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

export const getAiSummary = async (
  type: 'chat' | 'document',
  content: ChatMessage[] | StudyFile,
  model?: string,
  signal?: AbortSignal,
): Promise<Pick<ChatMessage, 'sources' | 'status'> & { blocks: ContentBlock[] }> => {
  if (type === 'document') {
    if (Array.isArray(content)) throw new Error('Choose one document to summarize.');
    return getAiResponse('Summarize this document in detail.', [content], false, model, false, undefined, signal);
  }
  // A generic RAG query cannot see this transcript and could retrieve
  // unrelated library material. Extract recent exchanges on this device.
  const exchanges: string[] = [];
  let question = '';
  const preview = (text: string, limit: number) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length > limit ? clean.slice(0, limit).trimEnd() + '…' : clean;
  };
  for (const message of content as ChatMessage[]) {
    if (message.isTyping) continue;
    if (message.sender === 'user') {
      question = message.id.startsWith('user-summary-') ? '' : preview(message.text, 120);
    } else if (question && !message.id.startsWith('ai-error-') && !message.id.startsWith('ai-summary-')) {
      const answer = message.blocks?.find(block => block.type === 'text')?.value || message.text;
      if (answer) exchanges.push('**' + question + '**\n\n' + preview(answer, 240));
      question = '';
    }
  }
  const value = exchanges.length
    ? ['**Recent questions and answer excerpts**', ...exchanges.slice(-5)].join('\n\n')
    : 'There are no completed answers to recap yet.';
  return { blocks: [{ type: 'text', value }] };
};

export const getAiResponse = async (
    question: string,
    contextFiles: StudyFile[] | undefined,
    performWebSearch: boolean,
    selectedModel?: string,
    levelUpMode: boolean = false,  // ← NEW: Level Up+ mode
    context?: { userId: string; questions: string[] },
    signal?: AbortSignal,
    style?: ChatStyleSettings
): Promise<{ 
    blocks: ContentBlock[], 
    suggestions: { displayText: string; query: string }[], 
    sources: (string | SourceReference)[],
    status?: ChatMessage['status'],
    metadata?: {
        context_quality?: number;
        context_retrieved?: boolean;
        grounded?: boolean;
    }
}> => {
    // Check if backend API is available
    const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

    try {
        // Try to use backend API first
        const session = typeof window === 'undefined' ? undefined : (window as ClerkWindow).Clerk?.session;
        let headers: Record<string, string>;
        let recentQuestions: string[] | undefined;
        if (import.meta.env.VITE_RAG_V2_PLANNING_ENABLED === 'true' &&
            context?.questions.length && session && session.user?.id === context.userId) {
            const token = await getClerkToken(session.getToken.bind(session));
            headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
            if (token && (window as ClerkWindow).Clerk?.session === session && session.user?.id === context.userId) {
                recentQuestions = context.questions;
            }
        } else {
            headers = await getAuthHeaders();
        }
        signal?.throwIfAborted();
        const styleFields: Record<string, string> = {};
        if (style?.studyMode && style.studyMode !== 'default') styleFields.study_mode = style.studyMode;
        if (style?.answerLength && style.answerLength !== 'standard') styleFields.answer_length = style.answerLength;
        const customInstructions = style?.customInstructions.trim();
        if (customInstructions) styleFields.custom_instructions = customInstructions;
        const response = await fetch(`${BACKEND_URL}/api/chat`, {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify({
                text: question,
                document_ids: contextFiles?.map(file => file.id),
                use_web_search: performWebSearch,
                model: selectedModel,  // ← Send model to backend
                level_up_mode: levelUpMode,  // ← NEW: Send Level Up+ mode
                ...(recentQuestions?.length ? { recent_questions: recentQuestions } : {}),
                ...styleFields,
            })
        });

        if (response.ok) {
            const data = await response.json();
            return {
                blocks: data.blocks || [],
                suggestions: data.suggestions || [],
                sources: data.sources || [],
                status: data.status ?? undefined,
                metadata: data.metadata || {} // Include context quality and other metadata
            };
        } else {
            // Parse error details from backend
            let errorInfo;
            try {
                errorInfo = await response.json();
            } catch {
                errorInfo = { message: `HTTP ${response.status}: ${response.statusText}` };
            }

            // Check if it's a structured error response
            if (errorInfo?.detail && typeof errorInfo.detail === 'object') {
                const detail = errorInfo.detail;
                const errorType = detail.error || 'unknown';
                const suggestion = detail.suggestion || 'Please try again.';
                const retryAfter = detail.retry_after;

                console.error(`⚠️ Backend API error (${errorType}):`, detail.message);

                // Throw a structured error that the frontend can handle
                const error = new Error(suggestion);
                (error as any).errorType = errorType;
                (error as any).retryAfter = retryAfter;
                (error as any).originalMessage = detail.message;
                throw error;
            } else {
                // Fallback for non-structured errors
                console.warn('⚠️  Backend API failed:', errorInfo);
                throw new Error(errorInfo?.message || errorInfo?.detail || 'Backend API failed');
            }
        }
    } catch (error) {
        if (error instanceof TypeError) {
            throw new Error('Could not reach the study service. Check your connection and try again.');
        }
        throw error;
    }
};
