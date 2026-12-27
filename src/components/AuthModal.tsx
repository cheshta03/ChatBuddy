import React, { useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User,
} from 'firebase/auth';
import { CheckCircle2, Lock, Mail, RefreshCw, X } from 'lucide-react';
import { auth } from '../lib/firebase';

interface AuthModalProps {
  reason?: string;
  currentUser: User | null;
  onSuccess: () => void;
  onClose: () => void;
}

function getFriendlyAuthError(err: unknown): { text: string; needsEmailEnable?: boolean } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return {
        text: 'Email/Password sign-in is not turned on in your Firebase Console yet. Enable it under Authentication → Sign-in method → Email/Password, or use Google Sign-In right now.',
        needsEmailEnable: true,
      };
    case 'auth/invalid-email':
      return { text: 'Please enter a valid email address.' };
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return { text: 'Incorrect email or password. Please try again.' };
    case 'auth/email-already-in-use':
      return { text: 'An account with this email already exists. Try logging in instead!' };
    case 'auth/weak-password':
      return { text: 'Please use a password with at least 6 characters.' };
    case 'auth/popup-closed-by-user':
      return { text: 'Google sign-in was closed before finishing. Please try again.' };
    case 'auth/too-many-requests':
      return { text: 'Too many attempts. Please wait a moment and try again.' };
    default:
      return {
        text: err instanceof Error ? err.message : 'Sign-in failed. Please try again.',
      };
  }
}

export function AuthModal({ reason, currentUser, onSuccess, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const needsVerification = Boolean(currentUser && !currentUser.emailVerified);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Please enter both your email and password.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // ignore email dispatch rate limits during immediate signup
        }
        setInfoMsg('Account created! Please check your inbox to verify your email, or continue below.');
        onSuccess();
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        onSuccess();
      }
    } catch (err) {
      const friendly = getFriendlyAuthError(err);
      setErrorMsg(friendly.text);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      onSuccess();
    } catch (err) {
      const friendly = getFriendlyAuthError(err);
      setErrorMsg(friendly.text);
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPassword() {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Enter your email above first so we can send a reset link.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setInfoMsg(`Password reset email sent to ${cleanEmail}. Check your inbox!`);
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err).text);
    } finally {
      setBusy(false);
    }
  }

  async function handleResendVerification() {
    if (!currentUser) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await sendEmailVerification(currentUser);
      setInfoMsg(`Verification link re-sent to ${currentUser.email}.`);
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err).text);
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshVerification() {
    if (!currentUser) return;
    setBusy(true);
    try {
      await currentUser.reload();
      if (auth.currentUser?.emailVerified) {
        onSuccess();
      } else {
        setInfoMsg('Still waiting for email verification. Click the link in your inbox, then tap refresh.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]">
      <div className="msg-pop-in w-full max-w-md overflow-hidden rounded-3xl border border-white bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-indigo-100 bg-gradient-to-r from-indigo-50 via-purple-50 to-pink-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-sm">
              <img
                src="/src/assets/images/chatbuddy_logo_1798369021011.jpg"
                alt="ChatBuddy logo"
                referrerPolicy="no-referrer"
                className="h-full w-full scale-[1.45] object-cover"
              />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {needsVerification
                  ? 'Verify your email'
                  : mode === 'signup'
                    ? 'Create your account'
                    : 'Log in to ChatBuddy'}
              </h2>
              <p className="text-xs text-slate-500">
                Unlock unlimited chat, history &amp; detailed insights
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-white/80 hover:text-slate-700 cursor-pointer"
            aria-label="Close login modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {reason && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 leading-relaxed">
              {reason}
            </div>
          )}

          {needsVerification ? (
            <div className="space-y-3 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
              <p className="text-xs text-slate-600 leading-relaxed">
                We sent a verification link to <strong>{currentUser?.email}</strong>. Click it to
                sync your profile safely to the cloud.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleResendVerification}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer disabled:opacity-50"
                >
                  Resend Email
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRefreshVerification}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  I&apos;ve Verified
                </button>
              </div>
              {infoMsg && <p className="text-xs text-emerald-700">{infoMsg}</p>}
              {errorMsg && <p className="text-xs text-rose-600">{errorMsg}</p>}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 rounded-2xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`rounded-xl py-2 text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`rounded-xl py-2 text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Log In
                </button>
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                {mode === 'signup' && (
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name (optional)"
                    maxLength={100}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none"
                  />
                )}

                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email address"
                    maxLength={254}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'Create password (6+ chars)' : 'Your password'}
                    minLength={6}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-purple-400 focus:bg-white focus:outline-none"
                  />
                </div>

                {mode === 'login' && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleForgotPassword}
                      className="text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 leading-relaxed">
                    {errorMsg}
                  </div>
                )}
                {infoMsg && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 leading-relaxed">
                    {infoMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-2xl bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 py-2.5 text-sm font-semibold text-white shadow-md shadow-purple-500/20 hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {busy
                    ? 'Please wait...'
                    : mode === 'signup'
                      ? 'Continue with Email'
                      : 'Log In with Email'}
                </button>
              </form>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium text-slate-400">or</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleLogin}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-bold text-indigo-600">
                  G
                </span>
                Continue with Google
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
