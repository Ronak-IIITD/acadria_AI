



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
  type: 'PDF' | 'TXT' | 'DOCX' | 'MD' | 'RTF' | 'PPTX' | 'PNG' | 'JPG' | 'JPEG';
  size: number; // in bytes
  content: string; // Base64 content for simplicity in this MVP
  status?: 'ready' | 'partial' | 'failed' | 'processing' | 'uploading' | 'deleted';
  sourceVersion?: string;
  coverage?: {
    unit_type: string; unit_count: number; extracted_units: number[];
    unsupported_units?: number[]; empty_units?: number[]; limitations?: string[];
  } | null;
  error?: string | null;
  createdAt?: string; // ISO timestamp supplied by the backend when available
}

export interface ContentBlock {
  type: 'text' | 'math' | 'code';
  value: string;
  language?: string; // For code blocks
  filename?: string; // Optional filename for code blocks
  citation_ids?: string[];
}

export interface SourceReference {
  title: string;
  document_id?: string;
  source_version?: string;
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
  status?: 'answered' | 'partial' | 'insufficient_evidence' | 'degraded';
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
  LOCAL_QWEN = 'ollama/qwen2.5:1.5b',
  GEMINI_FLASH = 'gemini-flash',
  GEMINI_PRO = 'gemini-pro',
  GROK = 'grok',
  GROQ = 'groq',
  NEMOTRON_3_5_LIGHTNING = 'nvidia/nemotron-3.5-lightning:free',
  GEMMA_4_31B = 'google/gemma-4-31b-it:free',
  PPLX_DECIDER_V1_3 = 'perplexity/pplx-decider-v1.3:free',
}

export const isOpenRouterModel = (model: AiModel): boolean =>
  [AiModel.NEMOTRON_3_5_LIGHTNING, AiModel.GEMMA_4_31B].includes(model);
