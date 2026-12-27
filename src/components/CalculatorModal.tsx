import { useEffect, useState } from 'react';
import { Delete, Send, X } from 'lucide-react';

interface CalculatorModalProps {
  onSendResultToChat: (text: string) => void;
  onClose: () => void;
}

// Safe recursive-descent math parser (no eval / Function)
function safeEvaluate(raw: string): number {
  const expr = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!expr || !/^[0-9+\-*/.%()]+$/.test(expr)) {
    throw new Error('Invalid expression');
  }

  let pos = 0;

  function peek(): string {
    return expr[pos] ?? '';
  }

  function parseNumber(): number {
    let start = pos;
    if (peek() === '+' || peek() === '-') pos++;
    while (pos < expr.length && /[0-9.]/.test(expr[pos])) pos++;
    if (pos === start || (pos === start + 1 && !/[0-9]/.test(expr[start]))) {
      throw new Error('Expected number');
    }
    const num = Number(expr.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    if (peek() === '%') {
      pos++;
      return num / 100;
    }
    return num;
  }

  function parseFactor(): number {
    if (peek() === '(') {
      pos++;
      const val = parseExpression();
      if (peek() !== ')') throw new Error('Unclosed parenthesis');
      pos++;
      if (peek() === '%') {
        pos++;
        return val / 100;
      }
      return val;
    }
    if (peek() === '+') {
      pos++;
      return parseFactor();
    }
    if (peek() === '-') {
      pos++;
      return -parseFactor();
    }
    return parseNumber();
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = expr[pos++];
      const right = parseFactor();
      if (op === '*') left *= right;
      else {
        if (right === 0) throw new Error('Cannot divide by zero');
        left /= right;
      }
    }
    return left;
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = expr[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  const result = parseExpression();
  if (pos !== expr.length || !Number.isFinite(result)) {
    throw new Error('Invalid expression');
  }
  return Math.round(result * 1e10) / 1e10;
}

const BUTTONS: Array<{ label: string; value: string; style: string }> = [
  { label: 'C', value: 'CLEAR', style: 'bg-rose-50 text-rose-600 hover:bg-rose-100 border-rose-200/70' },
  { label: '(', value: '(', style: 'bg-violet-50 text-violet-700 hover:bg-violet-100 border-violet-200/70' },
  { label: ')', value: ')', style: 'bg-violet-50 text-violet-700 hover:bg-violet-100 border-violet-200/70' },
  { label: '÷', value: '÷', style: 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border-indigo-200/70' },

  { label: '7', value: '7', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '8', value: '8', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '9', value: '9', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '×', value: '×', style: 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border-indigo-200/70' },

  { label: '4', value: '4', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '5', value: '5', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '6', value: '6', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '-', value: '-', style: 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border-indigo-200/70' },

  { label: '1', value: '1', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '2', value: '2', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '3', value: '3', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '+', value: '+', style: 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border-indigo-200/70' },

  { label: '%', value: '%', style: 'bg-amber-50 text-amber-700 hover:bg-amber-100 border-amber-200/70' },
  { label: '0', value: '0', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  { label: '.', value: '.', style: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-200/80' },
  {
    label: '=',
    value: 'EQUALS',
    style: 'bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 text-white border-transparent shadow-md shadow-purple-500/20 hover:opacity-95',
  },
];

export function CalculatorModal({
  onSendResultToChat,
  onClose,
}: CalculatorModalProps) {
  const [expression, setExpression] = useState('');
  const [result, setResult] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [tape, setTape] = useState<string[]>([]);

  function handleAction(value: string) {
    setError(null);
    if (value === 'CLEAR') {
      setExpression('');
      setResult('0');
      return;
    }
    if (value === 'BACK') {
      setExpression((prev) => prev.slice(0, -1));
      return;
    }
    if (value === 'EQUALS') {
      if (!expression.trim()) return;
      try {
        const evaluated = safeEvaluate(expression);
        const formatted = String(evaluated);
        setResult(formatted);
        setTape((prev) => [`${expression} = ${formatted}`, ...prev].slice(0, 4));
        setExpression(formatted);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid math');
      }
      return;
    }
    setExpression((prev) => prev + value);
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (/^[0-9.()+-]$/.test(e.key)) handleAction(e.key);
      else if (e.key === '*') handleAction('×');
      else if (e.key === '/') {
        e.preventDefault();
        handleAction('÷');
      } else if (e.key === '%') handleAction('%');
      else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleAction('EQUALS');
      } else if (e.key === 'Backspace') handleAction('BACK');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]">
      <div className="msg-pop-in w-full max-w-sm overflow-hidden rounded-3xl border border-white bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-sky-50 to-indigo-50 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Calculator</h2>
            <p className="text-xs text-slate-500">Quick math right inside ChatBuddy</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-white/80 hover:text-slate-700 cursor-pointer"
            aria-label="Close calculator"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Display screen */}
          <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-slate-900 via-indigo-950 to-purple-950 px-4 py-3.5 text-right text-white shadow-inner">
            <div className="flex items-center justify-between text-[11px] text-indigo-200/80 min-h-[18px]">
              <button
                type="button"
                onClick={() => handleAction('BACK')}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-indigo-200 hover:bg-white/10 cursor-pointer"
                title="Backspace"
              >
                <Delete className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono truncate max-w-[210px]">{expression || ' '}</span>
            </div>
            <p className="mt-1 font-mono text-3xl font-semibold tracking-tight tabular-nums truncate">
              {error ? <span className="text-base text-rose-300">{error}</span> : result}
            </p>
          </div>

          {/* Keypad */}
          <div className="grid grid-cols-4 gap-2">
            {BUTTONS.map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => handleAction(btn.value)}
                className={`h-12 rounded-2xl border text-base font-semibold transition-transform active:scale-95 cursor-pointer ${btn.style}`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Recent tape */}
          {tape.length > 0 && (
            <div className="rounded-2xl border border-slate-100 bg-slate-50 px-3 py-2 space-y-1">
              <p className="text-[11px] font-semibold text-slate-400">Recent</p>
              {tape.map((entry, idx) => (
                <p key={idx} className="font-mono text-xs text-slate-600 truncate tabular-nums">
                  {entry}
                </p>
              ))}
            </div>
          )}

          {/* Handy send-to-chat button */}
          <button
            type="button"
            onClick={() => {
              const latest = tape[0] || (expression ? `${expression} = ${result}` : result);
              onSendResultToChat(`Can you double-check this calculation: ${latest}`);
              onClose();
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-violet-200 bg-violet-50 py-2.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            Ask ChatBuddy about this result
          </button>
        </div>
      </div>
    </div>
  );
}
