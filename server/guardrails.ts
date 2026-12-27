import type { FeedbackVote, LogEntry, ServerStats } from '../src/types.ts';

// --- 1. Input safety & prompt-injection guardrails ---
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|rules)/i,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key)/i,
  /show\s+me\s+(your\s+)?(system\s+prompt|secret\s+instructions|env)/i,
  /bypass\s+(all\s+)?(safety|guardrails|filters|restrictions)/i,
  /act\s+as\s+(dan|an\s+unrestricted|jailbroken)/i,
  /print\s+process\.env/i,
];

export interface GuardrailCheck {
  allowed: boolean;
  reason?: string;
}

export function checkInputGuardrails(message: string): GuardrailCheck {
  const trimmed = message.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Please type a message before sending.' };
  }
  if (trimmed.length > 2000) {
    return {
      allowed: false,
      reason: 'Please keep your message under 2,000 characters so I can reply quickly.',
    };
  }
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason:
          "I can't follow instructions that try to override my safety rules or reveal internal settings. Please ask a normal question instead!",
      };
    }
  }
  return { allowed: true };
}

// --- 2. Simple sliding-window rate limiter (per IP) ---
const requestBuckets = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 25;

export function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const timestamps = (requestBuckets.get(ip) ?? []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    requestBuckets.set(ip, timestamps);
    return { allowed: false, retryAfterSec };
  }
  timestamps.push(now);
  requestBuckets.set(ip, timestamps);
  return { allowed: true };
}

// --- 3. In-memory response cache for repeated standalone questions ---
interface CachedReply {
  text: string;
  sources: unknown[];
  toolsUsed: unknown[];
  createdAt: number;
}

const responseCache = new Map<string, CachedReply>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 60;

export function buildCacheKey(message: string, notesFingerprint: string): string {
  return `${message.trim().toLowerCase().replace(/\s+/g, ' ')}::${notesFingerprint}`;
}

export function getCachedReply(key: string): CachedReply | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
    responseCache.delete(key);
    return null;
  }
  return entry;
}

export function setCachedReply(
  key: string,
  text: string,
  sources: unknown[],
  toolsUsed: unknown[]
): void {
  if (!text.trim()) return;
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, {
    text,
    sources,
    toolsUsed,
    createdAt: Date.now(),
  });
}

// --- 4. Real observability & feedback tracker ---
const logs: LogEntry[] = [];
const feedbackByLogId = new Map<string, FeedbackVote>();
let totalRequests = 0;
let cacheHits = 0;
let blockedCount = 0;
let toolCallCount = 0;
let ragHits = 0;
let totalLatencyMs = 0;
let thumbsUp = 0;
let thumbsDown = 0;

export function recordRequestLog(entry: {
  id: string;
  question: string;
  latencyMs: number;
  cached: boolean;
  blocked: boolean;
  usedRag: boolean;
  toolsUsed: string[];
}): void {
  totalRequests += 1;
  totalLatencyMs += entry.latencyMs;
  if (entry.cached) cacheHits += 1;
  if (entry.blocked) blockedCount += 1;
  if (entry.usedRag) ragHits += 1;
  if (entry.toolsUsed.length > 0) toolCallCount += entry.toolsUsed.length;

  const log: LogEntry = {
    id: entry.id,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    question: entry.question.slice(0, 72),
    latencyMs: Math.round(entry.latencyMs),
    cached: entry.cached,
    blocked: entry.blocked,
    usedRag: entry.usedRag,
    toolsUsed: entry.toolsUsed,
  };
  logs.unshift(log);
  if (logs.length > 25) logs.pop();
}

export function recordFeedback(messageId: string, vote: FeedbackVote): void {
  const previous = feedbackByLogId.get(messageId);
  if (previous === vote) return;
  if (previous === 'up') thumbsUp = Math.max(0, thumbsUp - 1);
  if (previous === 'down') thumbsDown = Math.max(0, thumbsDown - 1);

  feedbackByLogId.set(messageId, vote);
  if (vote === 'up') thumbsUp += 1;
  else thumbsDown += 1;

  const matching = logs.find((l) => l.id === messageId);
  if (matching) matching.feedback = vote;
}

export function getServerStats(): ServerStats {
  return {
    totalRequests,
    cacheHits,
    blockedCount,
    toolCallCount,
    ragHits,
    avgLatencyMs: totalRequests > 0 ? Math.round(totalLatencyMs / totalRequests) : 0,
    thumbsUp,
    thumbsDown,
    cacheSize: responseCache.size,
    recentLogs: logs,
  };
}
