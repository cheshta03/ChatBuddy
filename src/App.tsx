import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  BarChart3,
  BookOpen,
  Bot,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileUp,
  Lock,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  CalendarEvent,
  ChatSession,
  FeedbackVote,
  Message,
  NoteItem,
} from './types';
import { CalendarModal } from './components/CalendarModal';
import { CalculatorModal } from './components/CalculatorModal';
import { InsightsModal } from './components/InsightsModal';
import { AuthModal } from './components/AuthModal';
import {
  auth,
  ensureUserProfile,
  incrementUserMessageCount,
} from './lib/firebase';

const LEGACY_CHAT_KEY = 'chatbuddy_messages';
const SESSIONS_STORAGE_KEY = 'chatbuddy_sessions';
const NOTES_STORAGE_KEY = 'chatbuddy_notes';
const EVENTS_STORAGE_KEY = 'chatbuddy_calendar_events';
const TRIALS_STORAGE_KEY = 'chatbuddy_trials_used';
const MAX_FREE_TRIALS = 5;

const LOGO_URL = '/src/assets/images/chatbuddy_logo_1798369021011.jpg';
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

// Turns inline [1], [2] markers inside assistant text into clickable source buttons
function renderWithCitations(
  children: React.ReactNode,
  maxSources: number,
  onCitationClick: (idx: number) => void
): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child !== 'string' || maxSources === 0) return child;
    const parts = child.split(/(\[\d{1,2}\])/g);
    if (parts.length === 1) return child;

    return parts.map((part, i) => {
      const m = part.match(/^\[(\d{1,2})\]$/);
      if (!m) return <React.Fragment key={i}>{part}</React.Fragment>;
      const num = Number(m[1]);
      if (num < 1 || num > maxSources) return <React.Fragment key={i}>{part}</React.Fragment>;
      return (
        <button
          key={i}
          type="button"
          onClick={() => onCitationClick(num)}
          title={`View source #${num}`}
          className="mx-0.5 inline-flex items-center justify-center rounded bg-violet-100 px-1 py-0 font-mono text-[11px] font-semibold text-violet-700 hover:bg-violet-600 hover:text-white transition-colors cursor-pointer"
        >
          {num}
        </button>
      );
    });
  });
}

// Friendly starter prompts showcasing chat, coding, tool calling, and interview prep
const SUGGESTED_QUESTIONS = [
  {
    title: 'Explain simply',
    text: 'Explain how RAG helps an AI chatbot give accurate answers',
    cardClass: 'bg-sky-50/90 hover:bg-sky-100/90 border-sky-200/80 text-sky-900',
    titleClass: 'text-sky-600',
  },
  {
    title: 'Try Math Tool',
    text: 'Calculate (1450 * 0.18) + 275 using your calculator tool',
    cardClass: 'bg-emerald-50/90 hover:bg-emerald-100/90 border-emerald-200/80 text-emerald-900',
    titleClass: 'text-emerald-600',
  },
  {
    title: 'Check Calendar',
    text: 'What is today’s date and do I have any saved calendar reminders?',
    cardClass: 'bg-violet-50/90 hover:bg-violet-100/90 border-violet-200/80 text-violet-900',
    titleClass: 'text-violet-600',
  },
  {
    title: 'Interview prep',
    text: 'Give me 3 tips to introduce myself confidently in a fresher interview',
    cardClass: 'bg-amber-50/90 hover:bg-amber-100/90 border-amber-200/80 text-amber-900',
    titleClass: 'text-amber-600',
  },
];

function getTimeNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getShortDateLabel(): string {
  return new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function makeTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  return clean.length > 34 ? `${clean.slice(0, 34)}...` : clean;
}

function loadSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function loadInitialSessions(): ChatSession[] {
  const saved = loadSaved<ChatSession[]>(SESSIONS_STORAGE_KEY, []);
  if (saved.length > 0) return saved;

  const legacy = loadSaved<Message[]>(LEGACY_CHAT_KEY, []);
  if (legacy.length > 0) {
    const firstUser = legacy.find((m) => m.role === 'user');
    return [
      {
        id: `chat-${Date.now()}`,
        title: firstUser ? makeTitle(firstUser.text) : 'Previous Chat',
        updatedAt: getShortDateLabel(),
        messages: legacy,
      },
    ];
  }
  return [];
}

export default function App() {
  const [sessions, setSessions] = useState<ChatSession[]>(loadInitialSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [showMobileHistory, setShowMobileHistory] = useState(false);

  const [notes, setNotes] = useState<NoteItem[]>(() =>
    loadSaved<NoteItem[]>(NOTES_STORAGE_KEY, [])
  );
  const [events, setEvents] = useState<CalendarEvent[]>(() =>
    loadSaved<CalendarEvent[]>(EVENTS_STORAGE_KEY, [])
  );

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openSourcesId, setOpenSourcesId] = useState<string | null>(null);
  const [activeCitationIdx, setActiveCitationIdx] = useState<number | null>(null);

  // Auth & 5 free trials state
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [trialsUsed, setTrialsUsed] = useState<number>(() => {
    const saved = loadSaved<number>(TRIALS_STORAGE_KEY, 0);
    return Number.isFinite(saved) ? Math.min(MAX_FREE_TRIALS, Math.max(0, saved)) : 0;
  });
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalReason, setAuthModalReason] = useState<string | undefined>(undefined);

  // Tool modal toggles
  const [showNotes, setShowNotes] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showInsights, setShowInsights] = useState(false);

  // Notes form state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const messages = activeSession?.messages ?? [];

  const filteredSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [sessions, historySearch]);

  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // ignore storage errors
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // ignore storage errors
    }
  }, [notes]);

  useEffect(() => {
    try {
      localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(events));
    } catch {
      // ignore storage errors
    }
  }, [events]);

  useEffect(() => {
    try {
      localStorage.setItem(TRIALS_STORAGE_KEY, String(trialsUsed));
    } catch {
      // ignore storage errors
    }
  }, [trialsUsed]);

  // Listen to Firebase Auth state & sync Firestore user profile once verified
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user?.emailVerified) {
        void ensureUserProfile(user, loadSaved<number>(TRIALS_STORAGE_KEY, 0)).catch(() => {
          // structured error already logged in handleFirestoreError
        });
      }
    });
    return unsubscribe;
  }, []);

  // Sync guest free trial counter from server on boot / sign-out
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    async function syncTrials() {
      try {
        const token = authUser ? await authUser.getIdToken() : null;
        const res = await fetch('/api/trial-status', {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          used?: number;
        };
        if (!data.authenticated && typeof data.used === 'number') {
          setTrialsUsed((prev) => Math.max(prev, Math.min(MAX_FREE_TRIALS, data.used!)));
        }
      } catch {
        // ignore transient network failures on initial load
      }
    }
    void syncTrials();
    return () => {
      cancelled = true;
    };
  }, [authReady, authUser]);

  const trialsRemaining = authUser ? MAX_FREE_TRIALS : Math.max(0, MAX_FREE_TRIALS - trialsUsed);
  const isTrialExhausted = !authUser && trialsRemaining === 0;

  async function getAuthToken(): Promise<string | null> {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }

  function openLoginModal(reason?: string) {
    setAuthModalReason(reason);
    setShowAuthModal(true);
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      setShowInsights(false);
    } catch {
      // ignore sign-out errors
    }
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  function handleNewChat() {
    if (isLoading) return;
    setActiveSessionId(null);
    setOpenSourcesId(null);
    setActiveCitationIdx(null);
    setInput('');
    setShowMobileHistory(false);
    inputRef.current?.focus();
  }

  function handleSelectSession(id: string) {
    if (isLoading) return;
    setActiveSessionId(id);
    setOpenSourcesId(null);
    setActiveCitationIdx(null);
    setShowMobileHistory(false);
  }

  function handleDeleteSession(id: string) {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSessionId === id) {
      setActiveSessionId(null);
      setOpenSourcesId(null);
    }
  }

  function updateSessionMessages(
    sessionId: string,
    updater: (prev: Message[]) => Message[]
  ) {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              updatedAt: getShortDateLabel(),
              messages: updater(session.messages),
            }
          : session
      )
    );
  }

  // Send message to the 5-layer Node.js Express backend
  async function sendMessage(customText?: string) {
    const text = (customText ?? input).trim();
    if (!text || isLoading) return;

    if (!authUser && trialsUsed >= MAX_FREE_TRIALS) {
      openLoginModal(
        `You've used all ${MAX_FREE_TRIALS} free trials! Please log in with your email to continue chatting and view further details.`
      );
      return;
    }

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      time: getTimeNow(),
    };

    const botTempId = `bot-${Date.now() + 1}`;
    const botMsg: Message = {
      id: botTempId,
      role: 'assistant',
      text: '',
      time: getTimeNow(),
    };

    let targetSessionId = activeSessionId;
    let history: Array<{ role: 'user' | 'assistant'; text: string }> = [];

    if (!targetSessionId || !sessions.some((s) => s.id === targetSessionId)) {
      const newSession: ChatSession = {
        id: `chat-${Date.now()}`,
        title: makeTitle(text),
        updatedAt: getShortDateLabel(),
        messages: [userMsg, botMsg],
      };
      targetSessionId = newSession.id;
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(targetSessionId);
    } else {
      const existing = sessions.find((s) => s.id === targetSessionId);
      history = (existing?.messages ?? [])
        .filter((m) => !m.error && !m.blocked && m.text.trim())
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));

      setSessions((prev) => {
        const current = prev.find((s) => s.id === targetSessionId);
        if (!current) return prev;
        const updated: ChatSession = {
          ...current,
          updatedAt: getShortDateLabel(),
          messages: [...current.messages, userMsg, botMsg],
        };
        return [updated, ...prev.filter((s) => s.id !== targetSessionId)];
      });
    }

    setInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    setIsLoading(true);

    try {
      const token = await getAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          message: text,
          history,
          notes: notes.map((n) => ({ title: n.title, content: n.content })),
          events,
        }),
      });

      if (response.status === 403) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
          trialsUsed?: number;
        };
        if (errData.code === 'TRIAL_LIMIT_REACHED') {
          setTrialsUsed(MAX_FREE_TRIALS);
          setSessions((prev) =>
            prev.map((s) =>
              s.id === targetSessionId
                ? { ...s, messages: s.messages.filter((m) => m.id !== userMsg.id && m.id !== botTempId) }
                : s
            )
          );
          setInput(text);
          openLoginModal(
            errData.error ||
              `You've used all ${MAX_FREE_TRIALS} free trials! Please log in with your email to continue chatting and view further details.`
          );
          return;
        }
      }

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not reach the server.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let activeBotId = botTempId;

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
            updateSessionMessages(targetSessionId, (prev) =>
              prev.map((m) => (m.id === activeBotId ? { ...m, sources: data.sources } : m))
            );
          } else if (eventName === 'tools') {
            updateSessionMessages(targetSessionId, (prev) =>
              prev.map((m) => (m.id === activeBotId ? { ...m, toolsUsed: data.tools } : m))
            );
          } else if (eventName === 'delta') {
            updateSessionMessages(targetSessionId, (prev) =>
              prev.map((m) =>
                m.id === activeBotId ? { ...m, text: m.text + String(data.text ?? '') } : m
              )
            );
          } else if (eventName === 'blocked') {
            const newId = typeof data.id === 'string' ? data.id : activeBotId;
            updateSessionMessages(targetSessionId, (prev) =>
              prev.map((m) =>
                m.id === activeBotId
                  ? { ...m, id: newId, blocked: true, text: String(data.reason ?? '') }
                  : m
              )
            );
            activeBotId = newId;
          } else if (eventName === 'done') {
            const newId = typeof data.id === 'string' ? data.id : activeBotId;
            if (!authUser && typeof data.trialsUsed === 'number') {
              setTrialsUsed(Math.min(MAX_FREE_TRIALS, Math.max(0, data.trialsUsed)));
            } else if (authUser?.emailVerified) {
              void incrementUserMessageCount(authUser).catch(() => {
                // structured error already logged
              });
            }
            updateSessionMessages(targetSessionId, (prev) =>
              prev.map((m) =>
                m.id === activeBotId
                  ? {
                      ...m,
                      id: newId,
                      cached: Boolean(data.cached),
                      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
                    }
                  : m
              )
            );
            activeBotId = newId;
          } else if (eventName === 'error') {
            updateSessionMessages(targetSessionId, (prev) =>
              prev.map((m) =>
                m.id === activeBotId
                  ? { ...m, error: String(data.error ?? 'Something went wrong.') }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      updateSessionMessages(targetSessionId, (prev) =>
        prev.map((m) =>
          m.id === botTempId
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

  async function handleFeedback(msg: Message, vote: FeedbackVote) {
    if (!activeSessionId) return;
    updateSessionMessages(activeSessionId, (prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, feedback: vote } : m))
    );
    try {
      await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: msg.id, vote }),
      });
    } catch {
      // ignore feedback sync failures
    }
  }

  function handleCopy(msg: Message) {
    navigator.clipboard?.writeText(msg.text);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim() || !noteText.trim()) return;
    const chunks = Math.max(
      1,
      noteText
        .trim()
        .split(/\n{2,}/)
        .filter(Boolean).length
    );
    const item: NoteItem = {
      id: `note-${Date.now()}`,
      title: noteTitle.trim(),
      content: noteText.trim(),
      createdAt: getTimeNow(),
      chunkCount: chunks,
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
      const chunks = Math.max(
        1,
        content
          .trim()
          .split(/\n{2,}/)
          .filter(Boolean).length
      );
      setNotes((prev) => [
        {
          id: `note-${Date.now()}`,
          title: file.name.replace(/\.[^.]+$/, ''),
          content: content.trim(),
          createdAt: getTimeNow(),
          chunkCount: chunks,
        },
        ...prev,
      ]);
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  function handleDeleteNote(id: string) {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }

  function handleAddEvent(ev: Omit<CalendarEvent, 'id'>) {
    setEvents((prev) => [{ ...ev, id: `ev-${Date.now()}` }, ...prev]);
  }

  function handleDeleteEvent(id: string) {
    setEvents((prev) => prev.filter((e) => e.id !== id));
  }

  const historyPanel = (
    <div className="flex h-full flex-col border-r border-indigo-100/80 bg-white/75 backdrop-blur-sm">
      <div className="flex items-center justify-between px-4 py-3 border-b border-indigo-100/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-indigo-100 bg-white shadow-xs">
            <SafeAvatar
              src={LOGO_URL}
              alt="ChatBuddy logo"
              className="h-full w-full scale-[1.45] object-cover"
              fallback={<Bot className="h-4 w-4 text-indigo-600" />}
            />
          </div>
          <span className="truncate text-sm font-bold text-slate-900">ChatBuddy</span>
        </div>
        <button
          type="button"
          onClick={() => setShowMobileHistory(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 md:hidden cursor-pointer"
          aria-label="Close history"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={handleNewChat}
          disabled={isLoading}
          className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 px-3 py-2.5 text-xs font-semibold text-white shadow-sm shadow-purple-500/20 transition-all hover:opacity-95 disabled:opacity-50 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          New Chat
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search chats..."
            className="w-full rounded-xl border border-indigo-100 bg-white/90 py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-purple-400 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-1">
        {filteredSessions.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MessageSquare className="mx-auto mb-2 h-6 w-6 text-slate-300" />
            <p className="text-xs text-slate-400">
              {historySearch ? 'No matching chats' : 'Your saved chats appear here'}
            </p>
          </div>
        ) : (
          filteredSessions.map((session) => {
            const active = session.id === activeSessionId;
            return (
              <div
                key={session.id}
                className={`group flex items-center justify-between gap-1.5 rounded-2xl px-3 py-2.5 transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-indigo-100/90 to-purple-100/90 text-indigo-900'
                    : 'hover:bg-slate-100/80 text-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectSession(session.id)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <p className="truncate text-xs font-semibold">{session.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {session.updatedAt} · {session.messages.length} msgs
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSession(session.id)}
                  title="Delete chat"
                  className="shrink-0 rounded-lg p-1 text-slate-400 opacity-70 transition-opacity hover:bg-rose-50 hover:text-rose-600 hover:opacity-100 cursor-pointer"
                  aria-label={`Delete ${session.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Quick tool shortcuts */}
      <div className="border-t border-indigo-100/80 p-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setShowCalendar(true);
              setShowMobileHistory(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer whitespace-nowrap"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Calendar
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCalculator(true);
              setShowMobileHistory(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
          >
            <Calculator className="h-3.5 w-3.5" />
            Calculator
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowMobileHistory(false);
            if (!authUser) {
              openLoginModal('Log in with your email to view detailed Insights & Safety Logs.');
              return;
            }
            setShowInsights(true);
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 cursor-pointer whitespace-nowrap"
        >
          {authUser ? <BarChart3 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          Insights &amp; Safety Logs
        </button>

        {authUser ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-2.5 py-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-indigo-900">
                {authUser.displayName || authUser.email}
              </p>
              <p className="truncate text-[10px] text-indigo-600">
                {authUser.emailVerified ? 'Unlimited access' : 'Verify email to sync'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="Log out"
              aria-label="Log out"
              className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-rose-600 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setShowMobileHistory(false);
              openLoginModal();
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer whitespace-nowrap"
          >
            <LogIn className="h-3.5 w-3.5" />
            Log in ({trialsRemaining}/{MAX_FREE_TRIALS} free)
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="chat-page-bg flex h-screen w-screen items-center justify-center p-0 sm:p-5">
      {/* Animated colorful background shapes */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="bg-blob-1 absolute -left-24 -top-24 h-80 w-80 rounded-full bg-purple-400/35 blur-3xl sm:h-[420px] sm:w-[420px]" />
        <div className="bg-blob-2 absolute -right-20 top-10 h-72 w-72 rounded-full bg-sky-400/35 blur-3xl sm:h-[380px] sm:w-[380px]" />
        <div className="bg-blob-3 absolute -bottom-24 right-1/4 h-80 w-80 rounded-full bg-pink-400/30 blur-3xl sm:h-[400px] sm:w-[400px]" />
        <div className="bg-blob-4 absolute -bottom-20 -left-16 h-72 w-72 rounded-full bg-emerald-300/30 blur-3xl sm:h-[340px] sm:w-[340px]" />

        <span className="bg-orb absolute bottom-[-24px] left-[10%] h-3.5 w-3.5 rounded-full bg-violet-400/50" style={{ animationDuration: '14s', animationDelay: '0s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[24%] h-2.5 w-2.5 rounded-full bg-sky-400/55" style={{ animationDuration: '11s', animationDelay: '2s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[42%] h-4 w-4 rounded-full bg-pink-400/45" style={{ animationDuration: '16s', animationDelay: '4s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[60%] h-3 w-3 rounded-full bg-emerald-400/50" style={{ animationDuration: '13s', animationDelay: '1s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[76%] h-5 w-5 rounded-full bg-indigo-300/45" style={{ animationDuration: '18s', animationDelay: '3s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[88%] h-2.5 w-2.5 rounded-full bg-amber-300/55" style={{ animationDuration: '12s', animationDelay: '5s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[16%] h-2 w-2 rounded-full bg-rose-300/60" style={{ animationDuration: '15s', animationDelay: '6s' }} />
        <span className="bg-orb absolute bottom-[-24px] left-[68%] h-3.5 w-3.5 rounded-full bg-cyan-300/50" style={{ animationDuration: '17s', animationDelay: '7s' }} />
      </div>

      {/* Mobile slide-over History drawer */}
      {showMobileHistory && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="w-72 max-w-[82vw] shrink-0 shadow-2xl">{historyPanel}</div>
          <button
            type="button"
            className="flex-1 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={() => setShowMobileHistory(false)}
            aria-label="Close history drawer"
          />
        </div>
      )}

      {/* Main rounded app card */}
      <div className="relative z-10 flex h-full w-full max-w-5xl overflow-hidden bg-white/85 backdrop-blur-md sm:h-[90vh] sm:rounded-3xl sm:border sm:border-white sm:shadow-xl sm:shadow-indigo-900/10">
        <aside className="hidden w-64 shrink-0 md:block">{historyPanel}</aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Colorful header */}
          <header className="relative flex shrink-0 items-center justify-between gap-2 border-b border-indigo-100/80 bg-white/90 px-3.5 py-3 sm:px-5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowMobileHistory(true)}
                className="rounded-xl p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 md:hidden cursor-pointer shrink-0"
                aria-label="Open chat history"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="relative shrink-0">
                {isLoading && (
                  <span
                    aria-hidden="true"
                    className="avatar-ring pointer-events-none absolute inset-0 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500"
                  />
                )}
                <div
                  className={`relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-md shadow-purple-500/20 ${
                    isLoading ? 'avatar-talking' : ''
                  }`}
                >
                  <SafeAvatar
                    src={LOGO_URL}
                    alt="ChatBuddy logo"
                    className="h-full w-full scale-[1.45] object-cover"
                    fallback={<Bot className="h-5 w-5 text-indigo-600" />}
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
                      ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} indexed`
                      : 'RAG · Tools · Calendar · Calculator'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowCalendar(true)}
                title="Open Calendar"
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100 cursor-pointer whitespace-nowrap"
              >
                <CalendarDays className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">
                  Calendar{events.length > 0 ? ` (${events.length})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowCalculator(true)}
                title="Open Calculator"
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
              >
                <Calculator className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Calc</span>
              </button>

              <button
                type="button"
                onClick={() => setShowNotes(true)}
                title="Open Notes"
                className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-2 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100 cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  Notes{notes.length > 0 ? ` (${notes.length})` : ''}
                </span>
              </button>

              {authUser ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!authUser.emailVerified) {
                      openLoginModal('Verify your email to sync your profile safely across devices.');
                    } else {
                      void handleSignOut();
                    }
                  }}
                  title={authUser.emailVerified ? `Signed in as ${authUser.email} (click to sign out)` : 'Verify your email'}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 cursor-pointer whitespace-nowrap"
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {authUser.emailVerified ? 'Account' : 'Verify'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openLoginModal()}
                  title={`${trialsRemaining} of ${MAX_FREE_TRIALS} free trials left`}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isTrialExhausted
                      ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {isTrialExhausted ? 'Log in' : `${trialsRemaining}/${MAX_FREE_TRIALS} left`}
                  </span>
                </button>
              )}
            </div>

            {isLoading && (
              <div
                aria-hidden="true"
                className="header-shimmer absolute inset-x-0 bottom-0 h-[2.5px]"
              />
            )}
          </header>

          {/* Chat area */}
          <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center py-4">
                <div className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-white bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50 shadow-sm mb-5">
                  <SafeAvatar
                    src={WELCOME_BANNER_URL}
                    alt="Flowing pastel silk ribbons and soft stars backdrop"
                    className="absolute inset-0 h-full w-full object-cover opacity-90"
                    fallback={<div className="absolute inset-0 bg-gradient-to-br from-sky-100 via-violet-100 to-pink-100" />}
                  />
                  <div className="relative flex flex-col items-center px-6 py-7 bg-white/40 backdrop-blur-[1px]">
                    <div className="relative mb-3.5">
                      <span
                        aria-hidden="true"
                        className="avatar-ring pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-sky-400 via-indigo-500 to-pink-500 opacity-50"
                      />
                      <div className="avatar-talking relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-4 border-white bg-gradient-to-br from-sky-400 via-indigo-500 to-pink-500 text-white shadow-lg shadow-indigo-500/25">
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
                      Powered by hybrid RAG notes search, real function-calling tools, safety guardrails, and live caching.
                    </p>
                  </div>
                </div>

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
                  const sourceCount = msg.sources?.length ?? 0;
                  const isActivelyTalking =
                    !isUser && isLoading && idx === messages.length - 1 && !msg.error && !msg.blocked;

                  const handleInlineCitation = (num: number) => {
                    setOpenSourcesId(msg.id);
                    setActiveCitationIdx(num);
                  };

                  return (
                    <div
                      key={msg.id}
                      className={`msg-pop-in flex items-start gap-2.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                    >
                      <div className="relative shrink-0">
                        {isActivelyTalking && (
                          <span
                            aria-hidden="true"
                            className="avatar-ring pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500"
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

                      <div className={`max-w-[82%] min-w-0 ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
                        {/* Subtle real tool/guardrail context line above reply */}
                        {!isUser && msg.toolsUsed && msg.toolsUsed.length > 0 && (
                          <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-medium text-emerald-700">
                            {msg.toolsUsed.map((t, ti) => (
                              <span key={ti} className="inline-flex items-center gap-1">
                                <Wrench className="h-3 w-3" />
                                Used {t.name}
                              </span>
                            ))}
                          </div>
                        )}

                        <div
                          className={`rounded-2xl px-4 py-3 text-sm transition-shadow ${
                            isUser
                              ? 'rounded-tr-sm bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-md shadow-indigo-500/20'
                              : msg.blocked
                                ? 'rounded-tl-sm border border-amber-200 bg-amber-50 text-amber-900'
                                : msg.error
                                  ? 'rounded-tl-sm border border-rose-200 bg-rose-50 text-rose-700'
                                  : isActivelyTalking
                                    ? 'streaming-bubble rounded-tl-sm border border-transparent bg-white text-slate-800'
                                    : 'rounded-tl-sm border border-slate-200/80 bg-white/95 text-slate-800 shadow-xs'
                          }`}
                        >
                          {isUser ? (
                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                          ) : msg.blocked ? (
                            <div className="flex items-start gap-2">
                              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                              <p className="leading-relaxed">{msg.text}</p>
                            </div>
                          ) : msg.error ? (
                            <p className="leading-relaxed">{msg.error}</p>
                          ) : msg.text ? (
                            <div className="bot-markdown">
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  p: ({ children }) => (
                                    <p>{renderWithCitations(children, sourceCount, handleInlineCitation)}</p>
                                  ),
                                  li: ({ children }) => (
                                    <li>{renderWithCitations(children, sourceCount, handleInlineCitation)}</li>
                                  ),
                                  strong: ({ children }) => (
                                    <strong>{renderWithCitations(children, sourceCount, handleInlineCitation)}</strong>
                                  ),
                                }}
                              >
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

                        {/* Metadata & feedback action bar */}
                        <div className="mt-1 flex flex-wrap items-center gap-3 px-1 text-[11px] text-slate-400">
                          <span className="tabular-nums">
                            {msg.time}
                            {msg.latencyMs !== undefined && !isUser ? ` · ${msg.latencyMs}ms` : ''}
                          </span>

                          {!isUser && msg.cached && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-amber-600">
                              <Zap className="h-3 w-3" />
                              Cached
                            </span>
                          )}

                          {!isUser && msg.text && !msg.error && !msg.blocked && !isActivelyTalking && (
                            <>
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

                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleFeedback(msg, 'up')}
                                  aria-label="Helpful reply"
                                  className={`rounded p-0.5 transition-colors cursor-pointer ${
                                    msg.feedback === 'up'
                                      ? 'text-emerald-600 bg-emerald-50'
                                      : 'text-slate-400 hover:text-emerald-600'
                                  }`}
                                >
                                  <ThumbsUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleFeedback(msg, 'down')}
                                  aria-label="Not helpful"
                                  className={`rounded p-0.5 transition-colors cursor-pointer ${
                                    msg.feedback === 'down'
                                      ? 'text-rose-600 bg-rose-50'
                                      : 'text-slate-400 hover:text-rose-600'
                                  }`}
                                >
                                  <ThumbsDown className="h-3 w-3" />
                                </button>
                              </div>
                            </>
                          )}

                          {!isUser && msg.sources && msg.sources.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenSourcesId(sourcesOpen ? null : msg.id);
                                setActiveCitationIdx(null);
                              }}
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

                        {/* Expandable cited RAG snippets */}
                        {sourcesOpen && msg.sources && (
                          <div className="sources-reveal mt-2 w-full space-y-2 rounded-2xl border border-violet-200/80 bg-violet-50/80 p-3 text-xs">
                            {msg.sources.map((src) => {
                              const highlighted = activeCitationIdx === src.index;
                              return (
                                <div
                                  key={src.index}
                                  className={`rounded-xl bg-white p-2.5 border transition-colors ${
                                    highlighted
                                      ? 'border-violet-500 ring-2 ring-violet-200'
                                      : 'border-violet-100'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="font-semibold text-violet-700">
                                      [{src.index}] {src.noteTitle}
                                    </p>
                                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                      {src.matchType} · {src.score.toFixed(2)}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-slate-600 leading-relaxed">{src.text}</p>
                                </div>
                              );
                            })}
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
          <footer className="shrink-0 border-t border-indigo-100/80 bg-white/90 px-4 py-3 sm:px-6">
            {!authUser && (isTrialExhausted || trialsRemaining <= 2) && (
              <div
                className={`mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs ${
                  isTrialExhausted
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                <span className="font-medium">
                  {isTrialExhausted
                    ? `You've used all ${MAX_FREE_TRIALS} free trials. Log in with your email to continue chatting and see further details.`
                    : `Only ${trialsRemaining} free ${trialsRemaining === 1 ? 'trial' : 'trials'} left. Log in with your email anytime for unlimited chat.`}
                </span>
                <button
                  type="button"
                  onClick={() => openLoginModal()}
                  className="shrink-0 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  Log in with Email
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="flex items-end gap-2.5"
            >
              <textarea
                ref={inputRef}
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
                placeholder={
                  isTrialExhausted
                    ? 'Log in with your email to keep chatting...'
                    : 'Type your message here...'
                }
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
                {isTrialExhausted ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          </footer>
        </div>
      </div>

      {/* Notes Modal (RAG knowledge source) */}
      {showNotes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
          <div className="msg-pop-in flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">My Notes (RAG Layer)</h2>
                <p className="text-xs text-slate-500">
                  Chunked &amp; searched with hybrid embeddings + keywords
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNotes(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Close notes"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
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
                      Paste or upload a note above — ChatBuddy will cite matching chunks inline!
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
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {note.chunkCount ?? 1} chunks · {note.content.length} chars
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

      {/* Calendar Modal */}
      {showCalendar && (
        <CalendarModal
          events={events}
          onAddEvent={handleAddEvent}
          onDeleteEvent={handleDeleteEvent}
          onAskAboutDate={(dateLabel, dayEvents) => {
            const list = dayEvents
              .map((e) => `${e.time ? `${e.time} ` : ''}${e.title}`)
              .join(', ');
            sendMessage(`Help me plan my reminders for ${dateLabel}: ${list}`);
          }}
          onClose={() => setShowCalendar(false)}
        />
      )}

      {/* Calculator Modal */}
      {showCalculator && (
        <CalculatorModal
          onSendResultToChat={(prompt) => sendMessage(prompt)}
          onClose={() => setShowCalculator(false)}
        />
      )}

      {/* Insights & Safety Logs Modal */}
      {showInsights && (
        <InsightsModal
          getAuthToken={getAuthToken}
          onRequireLogin={() =>
            openLoginModal('Log in with your email to view detailed Insights & Safety Logs.')
          }
          onClose={() => setShowInsights(false)}
        />
      )}

      {/* Email / Google Auth Modal */}
      {showAuthModal && (
        <AuthModal
          reason={authModalReason}
          currentUser={authUser}
          onSuccess={() => {
            setAuthModalReason(undefined);
            setShowAuthModal(false);
          }}
          onClose={() => {
            setAuthModalReason(undefined);
            setShowAuthModal(false);
          }}
        />
      )}
    </div>
  );
}
