import { useEffect, useState } from 'react';
import { RefreshCw, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import type { ServerStats } from '../types';

interface InsightsModalProps {
  getAuthToken: () => Promise<string | null>;
  onRequireLogin: () => void;
  onClose: () => void;
}

export function InsightsModal({ getAuthToken, onRequireLogin, onClose }: InsightsModalProps) {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  async function loadStats() {
    setLoading(true);
    setAuthError(null);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/stats', {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.status === 401) {
        setAuthError('Please log in with your email to view detailed Insights & Safety Logs.');
        setStats(null);
        return;
      }
      if (res.ok) {
        setStats((await res.json()) as ServerStats);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStats();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
      <div className="msg-pop-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-amber-100 bg-gradient-to-r from-amber-50 via-pink-50 to-violet-50 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Chat Insights</h2>
            <p className="text-xs text-slate-500">
              Live request logs, response speed, caching, safety blocks, and feedback
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={loadStats}
              className="rounded-xl p-1.5 text-slate-500 hover:bg-white/80 hover:text-indigo-600 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-white/80 hover:text-slate-700 cursor-pointer"
              aria-label="Close insights"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {authError ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center space-y-3">
              <p className="text-xs font-medium text-amber-800">{authError}</p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireLogin();
                }}
                className="rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
              >
                Log in with Email
              </button>
            </div>
          ) : !stats ? (
            <p className="py-10 text-center text-xs text-slate-400">Loading insights...</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-indigo-600">Total Requests</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.totalRequests}
                  </p>
                </div>
                <div className="rounded-2xl border border-sky-100 bg-sky-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-sky-600">Avg Latency</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.avgLatencyMs}ms
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-emerald-600">Cache Hits</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.cacheHits}
                  </p>
                </div>
                <div className="rounded-2xl border border-violet-100 bg-violet-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-violet-600">Tool Calls</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.toolCallCount}
                  </p>
                </div>
                <div className="rounded-2xl border border-rose-100 bg-rose-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-rose-600">Blocked Prompts</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.blockedCount}
                  </p>
                </div>
                <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-3.5">
                  <p className="text-[11px] font-medium text-amber-600">User Feedback</p>
                  <div className="mt-1.5 flex items-center gap-3 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    <span className="inline-flex items-center gap-1 text-emerald-600">
                      <ThumbsUp className="h-3.5 w-3.5" />
                      {stats.thumbsUp}
                    </span>
                    <span className="inline-flex items-center gap-1 text-rose-500">
                      <ThumbsDown className="h-3.5 w-3.5" />
                      {stats.thumbsDown}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold text-slate-600">
                  Recent Activity ({stats.recentLogs.length})
                </h3>
                {stats.recentLogs.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                    Send a message in ChatBuddy to see real latency, tool calls, and cache hits here.
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-slate-200/80 divide-y divide-slate-100">
                    {stats.recentLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-slate-50/70"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-slate-800">{log.question}</p>
                          <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                            {log.time}
                            {log.blocked ? ' · Blocked by safety filter' : ''}
                            {log.cached ? ' · Cached reply' : ''}
                            {log.usedRag ? ' · Used Notes' : ''}
                            {log.toolsUsed.length > 0 ? ` · Tools: ${log.toolsUsed.join(', ')}` : ''}
                            {log.feedback ? ` · Feedback: ${log.feedback === 'up' ? 'Helpful' : 'Needs work'}` : ''}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-indigo-600 tabular-nums shrink-0">
                          {log.latencyMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
