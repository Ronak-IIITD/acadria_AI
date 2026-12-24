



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

// Server-verified free OpenRouter chat model IDs are dynamic strings.
export type AiModel = string;
