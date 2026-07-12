/**
 * Shared Type Definitions for KnowledgeHub AI
 */

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  userId: string;
  createdAt: string;
}

export interface Document {
  id: string;
  name: string;
  size: number;
  type: string; // 'pdf' | 'docx' | 'txt' | 'md' | 'csv' | 'url'
  status: 'processing' | 'completed' | 'failed';
  workspaceId: string;
  userId: string;
  metadata: {
    filename?: string;
    url?: string;
    title?: string;
    pageCount?: number;
    extractedAt: string;
    [key: string]: any;
  };
  createdAt: string;
}

export interface Chunk {
  id: string;
  documentId: string;
  workspaceId: string;
  text: string;
  pageNumber?: number;
  embedding?: number[];
  metadata: {
    source: string;
    title?: string;
    pageNumber?: number;
  };
}

export interface Conversation {
  id: string;
  title: string;
  workspaceId: string;
  userId: string;
  createdAt: string;
  summary?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: Citation[];
  agentLogs?: AgentLog[];
  timestamp: string;
}

export interface Citation {
  documentId: string;
  documentName: string;
  sourceType: string;
  pageNumber?: number;
  url?: string;
  text: string;
  score: number;
}

export interface AgentLog {
  agentName: string;
  status: 'info' | 'success' | 'warning' | 'error';
  message: string;
  timestamp: string;
}

export interface QueryAnalysis {
  isConversational: boolean;
  refinedQuery: string;
  intent: string;
  expandedQuery?: string;
  keywords?: string[];
}

export interface ContextEvaluation {
  isRelevant: boolean;
  score: number;
  reason: string;
}

export interface ValidationReport {
  isAccurate: boolean;
  hallucinations: string[];
  explanation: string;
}
