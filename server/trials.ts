import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';

export const MAX_FREE_TRIALS = 5;
const GUEST_COOKIE_NAME = 'cb_guest_id';
const COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

// In-memory guest trial counter keyed by server-issued HttpOnly cookie ID
const guestUsage = new Map<string, number>();

// Short-lived cache for verified Firebase ID tokens (avoids extra network latency per message)
interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  expiresAt: number;
}
const tokenCache = new Map<string, VerifiedUser>();

let cachedApiKey: string | null = null;
function getFirebaseApiKey(): string | null {
  if (cachedApiKey !== null) return cachedApiKey;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: string };
    cachedApiKey = typeof parsed.apiKey === 'string' && parsed.apiKey ? parsed.apiKey : null;
  } catch {
    cachedApiKey = null;
  }
  return cachedApiKey;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function getOrCreateGuestId(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  const existing = cookies[GUEST_COOKIE_NAME];
  if (existing && /^[a-zA-Z0-9_-]{12,128}$/.test(existing)) {
    return existing;
  }

  const newId = randomUUID();
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${GUEST_COOKIE_NAME}=${encodeURIComponent(newId)}; Path=/; HttpOnly; Max-Age=${COOKIE_MAX_AGE_SEC}; ${sameSite}`
  );
  return newId;
}

export function getGuestTrialStatus(guestId: string): {
  used: number;
  remaining: number;
  limit: number;
} {
  const used = guestUsage.get(guestId) ?? 0;
  return {
    used,
    remaining: Math.max(0, MAX_FREE_TRIALS - used),
    limit: MAX_FREE_TRIALS,
  };
}

export function recordGuestTrialUse(guestId: string): {
  used: number;
  remaining: number;
  limit: number;
} {
  const nextUsed = Math.min(MAX_FREE_TRIALS, (guestUsage.get(guestId) ?? 0) + 1);
  guestUsage.set(guestId, nextUsed);
  return {
    used: nextUsed,
    remaining: Math.max(0, MAX_FREE_TRIALS - nextUsed),
    limit: MAX_FREE_TRIALS,
  };
}

export async function verifyFirebaseIdToken(
  authHeader: string | undefined
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length < 40) return null;

  const now = Date.now();
  const cached = tokenCache.get(idToken);
  if (cached && cached.expiresAt > now) {
    return {
      uid: cached.uid,
      email: cached.email,
      emailVerified: cached.emailVerified,
    };
  }

  const apiKey = getFirebaseApiKey();
  if (!apiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;

    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.email) return null;

    // Bound in-memory token cache size
    if (tokenCache.size >= 500) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey) tokenCache.delete(oldestKey);
    }

    const entry: VerifiedUser = {
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      expiresAt: now + 5 * 60 * 1000,
    };
    tokenCache.set(idToken, entry);

    return {
      uid: entry.uid,
      email: entry.email,
      emailVerified: entry.emailVerified,
    };
  } catch {
    return null;
  }
}
