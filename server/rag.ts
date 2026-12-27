import type { NoteInput, SourceSnippet } from '../src/types.ts';
import { getGeminiClient } from './gemini.ts';

const EMBEDDING_MODEL = 'gemini-embedding-2';
const CHUNK_SIZE = 420;
const CHUNK_OVERLAP = 70;

const STOP_WORDS = new Set([
  'the', 'is', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'and', 'or',
  'what', 'how', 'why', 'when', 'where', 'who', 'can', 'you', 'me', 'my',
  'about', 'this', 'that', 'are', 'was', 'were', 'it', 'be', 'with',
]);

// Cache chunk embeddings in memory keyed by content hash text so we never re-embed unchanged notes
const chunkEmbeddingCache = new Map<string, number[]>();

function chunkText(text: string): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= CHUNK_SIZE) {
      chunks.push(para);
      continue;
    }
    let start = 0;
    while (start < para.length) {
      let end = Math.min(para.length, start + CHUNK_SIZE);
      if (end < para.length) {
        const snap = para.lastIndexOf(' ', end);
        if (snap > start + CHUNK_SIZE * 0.5) end = snap;
      }
      const piece = para.slice(start, end).trim();
      if (piece) chunks.push(piece);
      if (end >= para.length) break;
      start = Math.max(start + 1, end - CHUNK_OVERLAP);
    }
  }
  return chunks;
}

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (w) => w.length > 2 && !STOP_WORDS.has(w)
  );
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

async function embedMissingTexts(texts: string[]): Promise<Map<string, number[]>> {
  const missing = Array.from(new Set(texts)).filter((t) => !chunkEmbeddingCache.has(t));
  if (missing.length > 0) {
    const ai = getGeminiClient();
    const batchSize = 12;
    for (let i = 0; i < missing.length; i += batchSize) {
      const batch = missing.slice(i, i + batchSize);
      const res = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: batch,
      });
      const embeddings = res.embeddings ?? [];
      if (embeddings.length === batch.length) {
        batch.forEach((text, idx) => {
          const vals = embeddings[idx]?.values;
          if (vals && vals.length > 0) chunkEmbeddingCache.set(text, vals);
        });
      }
    }
  }
  return chunkEmbeddingCache;
}

export function fingerprintNotes(notes: NoteInput[]): string {
  if (!Array.isArray(notes) || notes.length === 0) return 'none';
  return notes
    .map((n) => `${n.title}:${n.content.length}`)
    .sort()
    .join('|');
}

// Real Hybrid RAG retrieval: combines dense cosine similarity (gemini-embedding-2) + keyword match score
export async function retrieveRelevantSources(
  question: string,
  notes: NoteInput[],
  topK = 3
): Promise<SourceSnippet[]> {
  if (!Array.isArray(notes) || notes.length === 0) return [];

  const allChunks: Array<{ noteTitle: string; text: string; key: string }> = [];
  for (const note of notes) {
    if (!note?.content || typeof note.content !== 'string') continue;
    const pieces = chunkText(note.content);
    for (const piece of pieces) {
      allChunks.push({
        noteTitle: note.title || 'Untitled Note',
        text: piece,
        key: `${note.title || 'Untitled Note'}\n${piece}`,
      });
    }
  }
  if (allChunks.length === 0) return [];

  // Keyword matching (lexical score 0..1)
  const qTokens = tokenize(question);
  const keywordScores = allChunks.map((chunk) => {
    if (qTokens.length === 0) return 0;
    const lower = `${chunk.noteTitle} ${chunk.text}`.toLowerCase();
    let hits = 0;
    for (const tok of qTokens) {
      if (lower.includes(tok)) hits += 1;
    }
    return hits / qTokens.length;
  });

  // Semantic embedding similarity (cosine score) with clean fallback to keyword-only
  let semanticScores: Array<number | null> = allChunks.map(() => null);
  let usedEmbeddings = false;
  try {
    const cache = await embedMissingTexts([question, ...allChunks.map((c) => c.key)]);
    const qVec = cache.get(question);
    if (qVec) {
      usedEmbeddings = true;
      semanticScores = allChunks.map((c) => {
        const vec = cache.get(c.key);
        return vec ? Math.max(0, cosineSimilarity(qVec, vec)) : 0;
      });
    }
  } catch {
    // Gracefully fall back to lexical keyword search if embedding quota is busy
  }

  const scored = allChunks.map((chunk, idx) => {
    const kw = keywordScores[idx];
    const sem = semanticScores[idx];
    const combined = usedEmbeddings && sem !== null ? sem * 0.7 + kw * 0.3 : kw;
    const matchType: SourceSnippet['matchType'] =
      usedEmbeddings && sem !== null
        ? kw > 0
          ? 'hybrid'
          : 'semantic'
        : 'keyword';

    return {
      noteTitle: chunk.noteTitle,
      text: chunk.text,
      score: Math.round(combined * 100) / 100,
      matchType,
      kw,
    };
  });

  const filtered = usedEmbeddings
    ? scored.filter((s) => s.score >= 0.25)
    : scored.filter((s) => s.kw > 0);

  return filtered
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ noteTitle, text, score, matchType }, idx) => ({
      index: idx + 1,
      noteTitle,
      text,
      score,
      matchType,
    }));
}
