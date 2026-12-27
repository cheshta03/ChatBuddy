export interface NoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  chunkCount?: number;
}

export interface NoteInput {
  title: string;
  content: string;
}

export interface SourceSnippet {
  index: number;
  noteTitle: string;
  text: string;
  score: number;
  matchType: 'hybrid' | 'semantic' | 'keyword';
}

export interface ToolUsage {
  name: string;
  args: Record<string, unknown>;
  result: string;
}

export interface ChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  time?: string;
}

export interface ChatRequestBody {
  message?: string;
  history?: ChatHistoryItem[];
  notes?: NoteInput[];
  events?: CalendarEvent[];
}

export type FeedbackVote = 'up' | 'down';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
  sources?: SourceSnippet[];
  toolsUsed?: ToolUsage[];
  cached?: boolean;
  blocked?: boolean;
  latencyMs?: number;
  feedback?: FeedbackVote;
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
  messages: Message[];
}

export interface LogEntry {
  id: string;
  time: string;
  question: string;
  latencyMs: number;
  cached: boolean;
  blocked: boolean;
  usedRag: boolean;
  toolsUsed: string[];
  feedback?: FeedbackVote;
}

export interface ServerStats {
  totalRequests: number;
  cacheHits: number;
  blockedCount: number;
  toolCallCount: number;
  ragHits: number;
  avgLatencyMs: number;
  thumbsUp: number;
  thumbsDown: number;
  cacheSize: number;
  recentLogs: LogEntry[];
}
