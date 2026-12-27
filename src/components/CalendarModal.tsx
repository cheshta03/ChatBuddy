import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import type { CalendarEvent } from '../types';

interface CalendarModalProps {
  events: CalendarEvent[];
  onAddEvent: (event: Omit<CalendarEvent, 'id'>) => void;
  onDeleteEvent: (id: string) => void;
  onAskAboutDate: (dateLabel: string, dayEvents: CalendarEvent[]) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function CalendarModal({
  events,
  onAddEvent,
  onDeleteEvent,
  onAskAboutDate,
  onClose,
}: CalendarModalProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = formatKey(today.getFullYear(), today.getMonth(), today.getDate());

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedKey, setSelectedKey] = useState(todayKey);
  const [eventTitle, setEventTitle] = useState('');
  const [eventTime, setEventTime] = useState('');

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [events]);

  const selectedEvents = eventsByDate.get(selectedKey) ?? [];

  const selectedDateLabel = useMemo(() => {
    const [y, m, d] = selectedKey.split('-').map(Number);
    return `${MONTHS[(m || 1) - 1]} ${d}, ${y}`;
  }, [selectedKey]);

  function goPrevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goNextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    onAddEvent({
      date: selectedKey,
      title: eventTitle.trim(),
      time: eventTime.trim() || undefined,
    });
    setEventTitle('');
    setEventTime('');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
      <div className="msg-pop-in flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-sky-100 bg-gradient-to-r from-sky-50 via-indigo-50 to-purple-50 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Calendar</h2>
            <p className="text-xs text-slate-500">Pick a date to view or save reminders</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-white/80 hover:text-slate-700 cursor-pointer"
            aria-label="Close calendar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-12">
          {/* Monthly calendar grid */}
          <div className="md:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={goPrevMonth}
                className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-bold text-slate-900">
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={goNextMonth}
                className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-400 mb-1.5">
              {WEEKDAYS.map((day) => (
                <div key={day} className="py-1">
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((day, idx) => {
                if (day === null) return <div key={`empty-${idx}`} />;
                const key = formatKey(viewYear, viewMonth, day);
                const isSelected = key === selectedKey;
                const isToday = key === todayKey;
                const hasEvents = (eventsByDate.get(key)?.length ?? 0) > 0;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedKey(key)}
                    className={`relative flex h-10 flex-col items-center justify-center rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 text-white shadow-sm'
                        : isToday
                          ? 'bg-sky-100 text-sky-700 ring-1 ring-sky-300'
                          : 'text-slate-700 hover:bg-violet-50 hover:text-violet-700'
                    }`}
                  >
                    <span>{day}</span>
                    {hasEvents && (
                      <span
                        className={`mt-0.5 h-1 w-1 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-pink-500'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setViewYear(today.getFullYear());
                setViewMonth(today.getMonth());
                setSelectedKey(todayKey);
              }}
              className="mt-3 text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
            >
              Jump to today
            </button>
          </div>

          {/* Day details & add reminder */}
          <div className="flex flex-col gap-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/60 via-purple-50/40 to-pink-50/40 p-4 md:col-span-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{selectedDateLabel}</h3>
              <p className="text-[11px] text-slate-500">
                {selectedEvents.length}{' '}
                {selectedEvents.length === 1 ? 'reminder' : 'reminders'}
              </p>
            </div>

            <form onSubmit={handleSaveEvent} className="space-y-2">
              <input
                type="text"
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Add reminder (e.g., Interview)"
                className="w-full rounded-xl border border-white bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="time"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="w-28 rounded-xl border border-white bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!eventTitle.trim()}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            </form>

            <div className="flex-1 space-y-2 overflow-y-auto">
              {selectedEvents.length === 0 ? (
                <p className="rounded-xl border border-dashed border-indigo-200/80 py-5 text-center text-xs text-slate-400">
                  No reminders for this day
                </p>
              ) : (
                selectedEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-white bg-white p-2.5 shadow-2xs"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 break-words">
                        {ev.title}
                      </p>
                      {ev.time && (
                        <p className="text-[11px] font-mono text-indigo-500">{ev.time}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteEvent(ev.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                      aria-label={`Delete ${ev.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {selectedEvents.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onAskAboutDate(selectedDateLabel, selectedEvents);
                  onClose();
                }}
                className="rounded-xl border border-violet-200 bg-white py-2 text-xs font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer"
              >
                Ask ChatBuddy about this day
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
