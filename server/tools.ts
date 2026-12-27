import type { CalendarEvent, ToolUsage } from '../src/types.ts';

// Safe recursive-descent math evaluator for the calculate_math tool (no eval / Function)
function evaluateMath(raw: string): number {
  const expr = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!expr || !/^[0-9+\-*/.%()]+$/.test(expr)) {
    throw new Error('Invalid math expression.');
  }

  let pos = 0;
  const peek = () => expr[pos] ?? '';

  function parseNumber(): number {
    const start = pos;
    if (peek() === '+' || peek() === '-') pos++;
    while (pos < expr.length && /[0-9.]/.test(expr[pos])) pos++;
    const num = Number(expr.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number.');
    if (peek() === '%') {
      pos++;
      return num / 100;
    }
    return num;
  }

  function parseFactor(): number {
    if (peek() === '(') {
      pos++;
      const val = parseExpr();
      if (peek() !== ')') throw new Error('Missing closing parenthesis.');
      pos++;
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
        if (right === 0) throw new Error('Division by zero.');
        left /= right;
      }
    }
    return left;
  }

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = expr[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  const out = parseExpr();
  if (pos !== expr.length || !Number.isFinite(out)) {
    throw new Error('Invalid math expression.');
  }
  return Math.round(out * 1e10) / 1e10;
}

// Tool schemas passed to Gemini Interactions API
export const CHAT_TOOLS = [
  {
    type: 'function' as const,
    name: 'calculate_math',
    description:
      'Safely calculate an exact arithmetic expression (addition, subtraction, multiplication, division, parentheses, percentages). Always use this for math questions.',
    parameters: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Arithmetic expression like "(120 * 0.15) + 45" or "2500 / 8".',
        },
      },
      required: ['expression'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_current_datetime',
    description: 'Get the current local date, day of the week, and time.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'check_calendar_reminders',
    description:
      'Check saved reminders from the user calendar. Pass an optional YYYY-MM-DD date to filter, or omit to return all upcoming reminders.',
    parameters: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: 'Optional date filter in YYYY-MM-DD format.',
        },
      },
    },
  },
];

export function executeTool(
  name: string,
  args: Record<string, unknown>,
  events: CalendarEvent[]
): ToolUsage {
  let result = '';

  if (name === 'calculate_math') {
    const expr = typeof args.expression === 'string' ? args.expression : '';
    try {
      const value = evaluateMath(expr);
      result = JSON.stringify({ expression: expr, result: value });
    } catch (err) {
      result = JSON.stringify({
        error: err instanceof Error ? err.message : 'Calculation failed.',
      });
    }
  } else if (name === 'get_current_datetime') {
    const now = new Date();
    result = JSON.stringify({
      date: now.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
      isoDate: now.toISOString().slice(0, 10),
      time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    });
  } else if (name === 'check_calendar_reminders') {
    const filterDate = typeof args.date === 'string' ? args.date.trim() : '';
    const list = Array.isArray(events)
      ? filterDate
        ? events.filter((e) => e.date === filterDate)
        : events
      : [];
    result = JSON.stringify({
      count: list.length,
      reminders: list.slice(0, 15).map((e) => ({
        date: e.date,
        time: e.time ?? null,
        title: e.title,
      })),
    });
  } else {
    result = JSON.stringify({ error: `Unknown tool: ${name}` });
  }

  return { name, args, result };
}
