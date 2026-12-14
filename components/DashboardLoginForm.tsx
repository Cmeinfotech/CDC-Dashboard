"use client";

import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';

export default function DashboardLoginForm({ nextPath = '/', failed = false }: { nextPath?: string; failed?: boolean }) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState(failed ? 'Sign-in failed. Check your credentials and try again.' : '');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const fields = new FormData(event.currentTarget);
    setError('');
    setSubmitting(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: fields.get('username'), password: fields.get('password') }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof result.error === 'string' ? result.error : 'Sign-in failed. Try again.');
        return;
      }
      window.location.replace(nextPath);
    } catch {
      setError('Could not connect. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return <form className="auth-form" method="post" action="/api/auth/login" onSubmit={submit}>
    <input type="hidden" name="next" value={nextPath} />
    <label htmlFor="dashboard-username">Username</label>
    <div className="auth-input-wrap"><UserRound size={17} aria-hidden="true" /><input id="dashboard-username" name="username" autoComplete="username" required maxLength={128} /></div>
    <label htmlFor="dashboard-password">Password</label>
    <div className="auth-input-wrap">
      <LockKeyhole size={17} aria-hidden="true" />
      <input id="dashboard-password" name="password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" required maxLength={1024} />
      <button type="button" className="auth-password-toggle" aria-controls="dashboard-password"
        aria-label={passwordVisible ? 'Hide password' : 'Show password'} onClick={() => setPasswordVisible(visible => !visible)}>
        {passwordVisible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
      </button>
    </div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button className="auth-submit" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'}{!submitting && <ArrowRight size={17} aria-hidden="true" />}</button>
  </form>;
}
