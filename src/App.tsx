import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileUp,
  Plus,
  Send,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { Message, NoteItem } from './types';

const CHAT_STORAGE_KEY = 'chatbuddy_messages';
const NOTES_STORAGE_KEY = 'chatbuddy_notes';

const BOT_AVATAR_URL = '/src/assets/images/bot_mascot_avatar_1798364432551.jpg';
const USER_AVATAR_URL = '/src/assets/images/user_avatar_icon_1798364431918.jpg';
const WELCOME_BANNER_URL = '/src/assets/images/welcome_banner_art_1798364431190.jpg';
const NOTES_EMPTY_URL = '/src/assets/images/notes_empty_art_1798364431864.jpg';

// Renders an image and smoothly falls back to an icon if it cannot load
function SafeAvatar({
  src,
  alt,
  className,
  fallback,
}: {
  src: string;
  alt: string;
  className: string;
  fallback: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

// Friendly starter questions with distinct pastel color themes
const SUGGESTED_QUESTIONS = [
  {
    title: 'Explain simply',
    text: 'Explain how a REST API works with a real-life example',
    cardClass: 'bg-sky-50/90 hover:bg-sky-100/90 border-sky-200/80 text-sky-900',
    titleClass: 'text-sky-600',
  },
  {
    title: 'Write code',
    text: 'Show me a simple Python function to check if a word is a palindrome',
    cardClass: 'bg-violet-50/90 hover:bg-violet-100/90 border-violet-200/80 text-violet-900',
    titleClass: 'text-violet-600',
  },
  {
    title: 'Interview prep',
    text: 'Give me 3 tips to introduce myself confidently in a fresher interview',
    cardClass: 'bg-emerald-50/90 hover:bg-emerald-100/90 border-emerald-200/80 text-emerald-900',
    titleClass: 'text-emerald-600',
  },
  {
    title: 'Study help',
    text: 'What is the difference between SQL and NoSQL databases?',
    cardClass: 'bg-amber-50/90 hover:bg-amber-100/90 border-amber-200/80 text-amber-900',
    titleClass: 'text-amber-600',
  },
];

function getTimeNow() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function loadSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [messages, setMessages] = useState<Message[]>(() =>
    loadSaved<Message[]>(CHAT_STORAGE_KEY, [])
  );
  const [notes, setNotes] = useState<NoteItem[]>(() =>
    loadSaved<NoteItem[]>(NOTES_STORAGE_KEY, [])
  );
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openSourcesId, setOpenSourcesId] = useState<string | null>(null);

  // Notes modal state
  const [showNotes, setShowNotes] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Save chat and notes in browser storage
  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // ignore storage errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // ignore storage errors
    }
  }, [notes]);

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  // Send a message to the Express backend and stream the reply
  async function sendMessage(customText?: string) {
    const text = (customText ?? input).trim();
    if (!text || isLoading) return;

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      time: getTimeNow(),
    };

    const botId = `bot-${Date.now() + 1}`;
    const botMsg: Message = {
      id: botId,
      role: 'assistant',
      text: '',
      time: getTimeNow(),
    };

    const history = messages
      .filter((m) => !m.error && m.text.trim())
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setInput('');
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history,
          notes: notes.map((n) => ({ title: n.title, content: n.content })),
        }),
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not reach the server.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          let eventName = 'message';
          let dataText = '';
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataText += line.slice(5).trim();
          }
          if (!dataText) continue;

          const data = JSON.parse(dataText);

          if (eventName === 'sources') {
            setMessages((prev) =>
              prev.map((m) => (m.id === botId ? { ...m, sources: data.sources } : m))
            );
          } else if (eventName === 'delta') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId ? { ...m, text: m.text + String(data.text ?? '') } : m
              )
            );
          } else if (eventName === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId
                  ? { ...m, error: String(data.error ?? 'Something went wrong.') }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botId
            ? {
                ...m,
                error: err instanceof Error ? err.message : 'Something went wrong.',
              }
            : m
        )
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleCopy(msg: Message) {
    navigator.clipboard?.writeText(msg.text);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function handleClearChat() {
    setMessages([]);
    setOpenSourcesId(null);
  }

  function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim() || !noteText.trim()) return;
    const item: NoteItem = {
      id: `note-${Date.now()}`,
      title: noteTitle.trim(),
      content: noteText.trim(),
      createdAt: getTimeNow(),
    };
    setNotes((prev) => [item, ...prev]);
    setNoteTitle('');
    setNoteText('');
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    if (content.trim()) {
      setNotes((prev) => [
        {
          id: `note-${Date.now()}`,
          title: file.name.replace(/\.[^.]+$/, ''),
          content: content.trim(),
          createdAt: getTimeNow(),
        },
        ...prev,
      ]);
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  function handleDeleteNote(id: string) {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }

  return (
    <div className="chat-page-bg flex h-screen w-screen items-center justify-center p-0 sm:p-5">
      {/* Animated colorful background shapes */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="bg-blob-1 absolute -left-24 -top-24 h-80 w-80 rounded-full bg-purple-400/35 blur-3xl sm:h-[420px] sm:w-[420px]" />
        <div className="bg-blob-2 absolute -right-20 top-10 h-72 w-72 rounded-full bg-sky-400/35 blur-3xl sm:h-[380px] sm:w-[380px]" />
        <div className="bg-blob-3 absolute -bottom-24 right-1/4 h-80 w-80 rounded-full bg-pink-400/30 blur-3xl sm:h-[400px] sm:w-[400px]" />
        <div className="bg-blob-4 absolute -bottom-20 -left-16 h-72 w-72 rounded-full bg-emerald-300/30 blur-3xl sm:h-[340px] sm:w-[340px]" />

        {/* Gently rising soft pastel orbs */}
        <span className="bg-orb absolute bottom-[-24px] left-[10%] h-3.5 w-3.5 rounded-full bg-violet-400/50" style={{ animationDuration: '14s', animationDelay: '0s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[24%] h-2.5 w-2.5 rounded-full bg-sky-400/55" style={{ animationDuration: '11s', animationDelay: '2s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[42%] h-4 w-4 rounded-full bg-pink-400/45" style={{ animationDuration: '16s', animationDelay: '4s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[60%] h-3 w-3 rounded-full bg-emerald-400/50" style={{ animationDuration: '13s', animationDelay: '1s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[76%] h-5 w-5 rounded-full bg-indigo-300/45" style={{ animationDuration: '18s', animationDelay: '3s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[88%] h-2.5 w-2.5 rounded-full bg-amber-300/55" style={{ animationDuration: '12s', animationDelay: '5s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[16%] h-2 w-2 rounded-full bg-rose-300/60" style={{ animationDuration: '15s', animationDelay: '6s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[68%] h-3.5 w-3.5 rounded-full bg-cyan-300/50" style={{ animationDuration: '17s', animationDelay: '7s' }} />
      </div>

      {/* Main rounded chat card */}
      <div className="relative z-10 flex h-full w-full max-w-3xl flex-col overflow-hidden bg-white/85 backdrop-blur-md sm:h-[90vh] sm:rounded-3xl sm:border sm:border-white sm:shadow-xl sm:shadow-indigo-900/10">
        {/* Colorful header */}
        <header className="relative flex shrink-0 items-center justify-between border-b border-indigo-100/80 bg-white/90 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              {isLoading && (
                <span
                  aria-hidden="true"
                  className="avatar-ring pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500"
                />
              )}
              <div
                className={`relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 text-white shadow-md shadow-purple-500/25 ${
                  isLoading ? 'avatar-talking' : ''
                }`}
              >
                <SafeAvatar
                  src={BOT_AVATAR_URL}
                  alt="ChatBuddy robot mascot"
                  className="h-full w-full object-cover"
                  fallback={<Bot className="h-5 w-5" />}
                />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900 leading-tight truncate">
                  ChatBuddy
                </h1>
                {isLoading && (
                  <span className="inline-flex items-center gap-0.5 h-3.5" aria-hidden="true">
                    <span className="wave-bar h-3 w-0.5 rounded-full bg-indigo-500" />
                    <span className="wave-bar h-3.5 w-0.5 rounded-full bg-purple-500" />
                    <span className="wave-bar h-2.5 w-0.5 rounded-full bg-pink-500" />
                    <span className="wave-bar h-3 w-0.5 rounded-full bg-sky-500" />
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">
                {isLoading
                  ? 'Replying...'
                  : notes.length > 0
                    ? `Ready to chat · ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} saved`
                    : 'Ask me anything or add your notes'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNotes(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100 cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Notes{notes.length > 0 ? ` (${notes.length})` : ''}</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                title="Clear chat"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
          </div>

          {/* Live animated shimmer line along bottom edge while bot replies */}
          {isLoading && (
            <div
              aria-hidden="true"
              className="header-shimmer absolute inset-x-0 bottom-0 h-[2.5px]"
            />
          )}
        </header>

        {/* Chat message area */}
        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center py-4">
              {/* Illustrated welcome hero card */}
              <div className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-white bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50 shadow-sm mb-6">
                <SafeAvatar
                  src={WELCOME_BANNER_URL}
                  alt="Flowing pastel silk ribbons and soft stars backdrop"
                  className="absolute inset-0 h-full w-full object-cover opacity-90"
                  fallback={<div className="absolute inset-0 bg-gradient-to-br from-sky-100 via-violet-100 to-pink-100" />}
                />
                <div className="relative flex flex-col items-center px-6 py-7 sm:py-8 bg-white/40 backdrop-blur-[1px]">
                  <div className="relative mb-3.5">
                    <span
                      aria-hidden="true"
                      className="avatar-ring pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-sky-400 via-indigo-500 to-pink-500 opacity-50"
                    />
                    <div className="avatar-talking relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-4 border-white bg-gradient-to-br from-sky-400 via-indigo-500 to-pink-500 text-white shadow-lg shadow-indigo-500/25 sm:h-28 sm:w-28">
                      <SafeAvatar
                        src={BOT_AVATAR_URL}
                        alt="ChatBuddy smiling robot mascot"
                        className="h-full w-full object-cover"
                        fallback={<Bot className="h-10 w-10" />}
                      />
                    </div>
                  </div>
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                    Hi! How can I help today?
                  </h2>
                  <p className="mt-1.5 max-w-md text-sm text-slate-700">
                    Type a question below, pick a quick prompt, or add your own notes so I can answer straight from them.
                  </p>
                </div>
              </div>

              {/* Colorful starter cards */}
              <div className="grid w-full max-w-xl gap-3 sm:grid-cols-2">
                {SUGGESTED_QUESTIONS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => sendMessage(item.text)}
                    className={`rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${item.cardClass}`}
                  >
                    <span className={`block text-xs font-semibold ${item.titleClass}`}>
                      {item.title}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed font-medium">
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const sourcesOpen = openSourcesId === msg.id;
                const isActivelyTalking =
                  !isUser && isLoading && idx === messages.length - 1 && !msg.error;

                return (
                  <div
                    key={msg.id}
                    className={`msg-pop-in flex items-start gap-2.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    {/* Avatar with animated talking halo when replying */}
                    <div className="relative shrink-0">
                      {isActivelyTalking && (
                        <span
                          aria-hidden="true"
                          className="avatar-ring pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500"
                        />
                      )}
                      <div
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border-2 border-white text-white shadow-sm ${
                          isUser
                            ? 'bg-gradient-to-br from-sky-500 to-indigo-600'
                            : 'bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500'
                        } ${isActivelyTalking ? 'avatar-talking' : ''}`}
                      >
                        {isUser ? (
                          <SafeAvatar
                            src={USER_AVATAR_URL}
                            alt="User avatar"
                            className="h-full w-full object-cover"
                            fallback={<User className="h-4 w-4" />}
                          />
                        ) : (
                          <SafeAvatar
                            src={BOT_AVATAR_URL}
                            alt="ChatBuddy mascot"
                            className="h-full w-full object-cover"
                            fallback={<Bot className="h-4 w-4" />}
                          />
                        )}
                      </div>
                    </div>

                    {/* Bubble */}
                    <div className={`max-w-[82%] min-w-0 ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
                      <div
                        className={`rounded-2xl px-4 py-3 text-sm transition-shadow ${
                          isUser
                            ? 'rounded-tr-sm bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-md shadow-indigo-500/20'
                            : msg.error
                              ? 'rounded-tl-sm border border-rose-200 bg-rose-50 text-rose-700'
                              : isActivelyTalking
                                ? 'streaming-bubble rounded-tl-sm border border-transparent bg-white text-slate-800'
                                : 'rounded-tl-sm border border-slate-200/80 bg-white/95 text-slate-800 shadow-xs'
                        }`}
                      >
                        {isUser ? (
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        ) : msg.error ? (
                          <p className="leading-relaxed">{msg.error}</p>
                        ) : msg.text ? (
                          <div className="bot-markdown">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {msg.text}
                            </ReactMarkdown>
                            {isActivelyTalking && (
                              <span
                                aria-hidden="true"
                                className="typing-caret ml-1 inline-block h-4 w-1.5 translate-y-[3px] rounded-full bg-gradient-to-b from-indigo-500 via-purple-500 to-pink-500"
                              />
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2.5 py-0.5">
                            <div className="flex items-center gap-1 h-4" aria-hidden="true">
                              <span className="wave-bar h-3.5 w-1 rounded-full bg-indigo-500" />
                              <span className="wave-bar h-4 w-1 rounded-full bg-purple-500" />
                              <span className="wave-bar h-3 w-1 rounded-full bg-pink-500" />
                              <span className="wave-bar h-3.5 w-1 rounded-full bg-sky-500" />
                            </div>
                            <span className="text-xs font-medium text-slate-500">
                              Thinking...
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Quiet helper row: time, copy, optional sources */}
                      <div className="mt-1 flex flex-wrap items-center gap-3 px-1 text-[11px] text-slate-400">
                        <span>{msg.time}</span>
                        {!isUser && msg.text && !msg.error && !isActivelyTalking && (
                          <button
                            type="button"
                            onClick={() => handleCopy(msg)}
                            className="inline-flex items-center gap-1 font-medium text-slate-500 transition-colors hover:text-indigo-600 cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        )}
                        {!isUser && msg.sources && msg.sources.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setOpenSourcesId(sourcesOpen ? null : msg.id)}
                            className="inline-flex items-center gap-1 font-medium text-violet-600 transition-colors hover:text-violet-800 cursor-pointer"
                          >
                            Sources ({msg.sources.length})
                            {sourcesOpen ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>

                      {/* Expandable source snippets from user notes */}
                      {sourcesOpen && msg.sources && (
                        <div className="sources-reveal mt-2 w-full space-y-2 rounded-2xl border border-violet-200/80 bg-violet-50/80 p-3 text-xs">
                          {msg.sources.map((src, i) => (
                            <div key={i} className="rounded-xl bg-white p-2.5 border border-violet-100">
                              <p className="font-semibold text-violet-700">{src.noteTitle}</p>
                              <p className="mt-1 text-slate-600 leading-relaxed">{src.text}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
          )}
        </main>

        {/* Message input bar */}
        <footer className="shrink-0 border-t border-indigo-100/80 bg-white/90 px-4 py-3.5 sm:px-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-end gap-2.5"
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Type your message here..."
              className="flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:border-purple-400 focus:bg-white focus:outline-none focus:ring-3 focus:ring-purple-200/60"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              aria-label="Send message"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 text-white shadow-md shadow-purple-500/25 transition-all hover:opacity-95 hover:scale-[1.05] active:scale-95 disabled:opacity-40 disabled:hover:scale-100 cursor-pointer ${
                input.trim() && !isLoading ? 'send-ready' : ''
              }`}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </footer>
      </div>

      {/* Simple Notes Modal (optional mini-RAG) */}
      {showNotes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">My Notes</h2>
                <p className="text-xs text-slate-500">
                  Add text or upload a .txt/.md file for answers based on your notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNotes(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Add note form */}
              <form onSubmit={handleAddNote} className="space-y-3 rounded-2xl bg-gradient-to-br from-indigo-50/70 via-purple-50/50 to-pink-50/50 p-4 border border-indigo-100">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title (e.g., College Project Notes)"
                  className="w-full rounded-xl border border-white bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Paste your text or study notes here..."
                  className="w-full resize-none rounded-xl border border-white bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-violet-200 bg-white px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-50">
                    <FileUp className="h-3.5 w-3.5" />
                    Upload .txt / .md
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".txt,.md,.csv,.json,text/plain,text/markdown"
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={!noteTitle.trim() || !noteText.trim()}
                    className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save Note
                  </button>
                </div>
              </form>

              {/* Saved notes list */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-600">
                  Saved Notes ({notes.length})
                </h3>
                {notes.length === 0 ? (
                  <div className="flex flex-col items-center rounded-2xl border border-dashed border-violet-200 bg-violet-50/40 px-4 py-5 text-center">
                    <div className="mb-3 w-44 overflow-hidden rounded-2xl border border-white shadow-sm bg-gradient-to-br from-indigo-50 to-pink-50">
                      <SafeAvatar
                        src={NOTES_EMPTY_URL}
                        alt="Floating pastel notebooks and sticky notes illustration"
                        className="h-32 w-full object-cover"
                        fallback={<BookOpen className="mx-auto my-10 h-8 w-8 text-violet-400" />}
                      />
                    </div>
                    <p className="text-xs font-medium text-slate-600">
                      No notes added yet
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Paste or upload a note above — ChatBuddy still works great without them!
                    </p>
                  </div>
                ) : (
                  notes.map((note) => (
                    <div
                      key={note.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {note.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                          {note.content}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(note.id)}
                        className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        aria-label={`Delete ${note.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
