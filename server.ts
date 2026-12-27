import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  GENERATION_MODEL,
  formatGeminiError,
  getGeminiClient,
} from './server/gemini.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '5mb' }));

interface SimpleNote {
  title: string;
  content: string;
}

// Simple keyword matching helper so the bot can answer from user-added notes
function findRelevantSnippets(question: string, notes: SimpleNote[]) {
  if (!Array.isArray(notes) || notes.length === 0) return [];

  const stopWords = new Set([
    'the', 'is', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'and', 'or',
    'what', 'how', 'why', 'when', 'where', 'who', 'can', 'you', 'me', 'my',
    'about', 'this', 'that', 'are', 'was', 'were', 'it', 'be', 'with',
  ]);

  const words = (question.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (w) => w.length > 2 && !stopWords.has(w)
  );

  const snippets: Array<{ noteTitle: string; text: string; score: number }> = [];

  for (const note of notes) {
    const paragraphs = note.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    for (const para of paragraphs) {
      const lower = `${note.title} ${para}`.toLowerCase();
      let score = 0;
      for (const word of words) {
        if (lower.includes(word)) score += 1;
      }
      if (score > 0 || words.length === 0) {
        snippets.push({
          noteTitle: note.title,
          text: para.slice(0, 600),
          score,
        });
      }
    }
  }

  return snippets
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ noteTitle, text }) => ({ noteTitle, text }));
}

// Main streaming chat endpoint
app.post('/api/chat', async (req, res) => {
  const { message, history = [], notes = [] } = req.body as {
    message?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    notes?: SimpleNote[];
  };

  if (!message || typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Please enter a message.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
    }
  });

  try {
    const sources = findRelevantSnippets(message.trim(), notes);
    if (sources.length > 0) {
      sendEvent('sources', { sources });
    }

    const recentChat = Array.isArray(history)
      ? history
          .slice(-6)
          .map((item) => `${item.role === 'user' ? 'User' : 'Assistant'}: ${item.text}`)
          .join('\n')
      : '';

    const notesText =
      sources.length > 0
        ? `Helpful Notes from the user:\n${sources
            .map((s, idx) => `${idx + 1}. [${s.noteTitle}] ${s.text}`)
            .join('\n\n')}\n\n`
        : '';

    const prompt = [
      recentChat ? `Previous conversation:\n${recentChat}\n` : '',
      notesText,
      `User question: ${message.trim()}`,
    ]
      .filter(Boolean)
      .join('\n');

    const systemInstruction =
      sources.length > 0
        ? 'You are ChatBuddy, a warm, friendly, and quick AI assistant. Use the provided user notes when they help answer the question, and mention the note title naturally. Keep answers clear, direct, and easy to read.'
        : 'You are ChatBuddy, a warm, friendly, and quick AI assistant. Reply directly, clearly, and concisely using short paragraphs or bullet points when helpful.';

    const ai = getGeminiClient();
    const stream = await ai.interactions.create({
      model: GENERATION_MODEL,
      system_instruction: systemInstruction,
      input: prompt,
      generation_config: { thinking_level: 'minimal' },
      stream: true,
      store: false,
    });

    let sentText = false;
    let streamError: string | null = null;

    for await (const event of stream) {
      if (closed) break;
      if (event.event_type === 'error') {
        const msg =
          typeof (event as { error?: { message?: string } }).error?.message === 'string'
            ? (event as { error?: { message?: string } }).error!.message!
            : 'The AI service returned an error. Please try again.';
        streamError = msg;
        break;
      }
      if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
        sentText = true;
        sendEvent('delta', { text: event.delta.text });
      }
    }

    if (streamError) {
      sendEvent('error', { error: formatGeminiError(streamError) });
    } else if (!sentText && !closed) {
      sendEvent('error', {
        error: 'No reply was returned. Please send your question again.',
      });
    } else {
      sendEvent('done', {});
    }
    res.end();
  } catch (err) {
    sendEvent('error', { error: formatGeminiError(err) });
    res.end();
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChatBuddy server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
