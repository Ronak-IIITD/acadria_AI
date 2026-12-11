



export interface User {
  name: string;
  email: string;
  photoURL?: string;
  uid?: string;
  isAdmin?: boolean;
  plan?: 'free' | 'pro' | 'team' | 'admin';
  privileges?: string[];
}

export interface StudyFile {
  id: string;
  name: string;
  type: 'PDF' | 'TXT' | 'DOCX' | 'MD' | 'RTF' | 'PPTX';
  size: number; // in bytes
  content: string; // Base64 content for simplicity in this MVP
  createdAt?: string; // ISO timestamp supplied by the backend when available
}

export interface ContentBlock {
  type: 'text' | 'math' | 'code';
  value: string;
  language?: string; // For code blocks
  filename?: string; // Optional filename for code blocks
}

export interface SourceReference {
  title: string;
  document_id?: string;
  page?: number;
  page_index?: number;
  page_label?: string;
  page_size?: [number, number];
  bbox?: [number, number, number, number];
  quote?: string;
  evidence_id?: string;
}

export interface ChatMessage {
  id: string;
  text: string; // Deprecated: use blocks instead
  blocks?: ContentBlock[]; // NEW: Structured content blocks
  sender: 'user' | 'ai';
  timestamp: number;
  isTyping?: boolean;
  followUpSuggestions?: {
    displayText: string;
    query: string;
  }[];
  sources?: (string | SourceReference)[];
  metadata?: {
    context_quality?: number;
    context_retrieved?: boolean;
    grounded?: boolean;
  };
}

export enum AiModel {
  GEMINI_FLASH = 'gemini-flash',
  GEMINI_PRO = 'gemini-pro',
  GEMINI_2_0_FLASH_EXP = 'gemini-2.0-flash-exp',
  GEMINI_2_5_FLASH = 'gemini-2.5-flash',
  GEMINI_2_5_PRO = 'gemini-2.5-pro',
  GEMINI_3_PRO = 'gemini-3-pro',
  GROK = 'grok',
  LLAMA3_70B = 'llama3-70b-8192',
  MIXTRAL_8X7B = 'mixtral-8x7b-32768',
  GEMMA_7B = 'gemma-7b-it',
  GPT4ALL = 'gpt4all',
  LLAMA2 = 'llama2',
  NEMOTRON_3_5_LIGHTNING = 'nvidia/nemotron-3.5-lightning:free',
  GEMMA_4_31B = 'google/gemma-4-31b-it:free',
  PPLX_DECIDER_V1_3 = 'perplexity/pplx-decider-v1.3:free',
}

export const isOpenRouterModel = (model: AiModel): boolean =>
  [AiModel.NEMOTRON_3_5_LIGHTNING, AiModel.GEMMA_4_31B].includes(model);
