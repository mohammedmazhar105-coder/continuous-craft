import { useId, useState } from 'react';
import { apiJson } from '../api.js';
import { validateEmail, validateIndianMobile } from './validation.js';

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="cc-label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-ink/70">{hint}</span> : null}
    </label>
  );
}

function FieldError({ message }) {
  return message ? <span className="mt-1 block text-xs text-red-700">{message}</span> : null;
}

/**
 * The existing password-based login and registration form, shared by the
 * homeowner sign-in screen and the public sign-in popup. It talks to the same
 * /auth/login and /auth/register endpoints; it is not a second auth system.
 */
export default function AuthForm({ onAuthenticated, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const idPrefix = useId();
  const emailError = form.email ? validateEmail(form.email) : '';
  const phoneError = mode === 'register' && form.phone ? validateIndianMobile(form.phone) : '';

  function changeMode(nextMode) {
    setMode(nextMode);
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    const message = mode === 'register' ? phoneError || emailError : emailError;
    if (message) {
      setError(message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = mode === 'register' ? form : { email: form.email, password: form.password };
      await apiJson(mode === 'register' ? '/auth/register' : '/auth/login', 'POST', payload);
      await onAuthenticated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-2" role="group" aria-label="Account access">
        <button
          aria-pressed={mode === 'login'}
          className={`cc-btn flex-1 ${mode === 'login' ? 'bg-forest text-white' : 'border border-line bg-white text-ink'}`}
          onClick={() => changeMode('login')}
          type="button"
        >
          Sign in
        </button>
        <button
          aria-pressed={mode === 'register'}
          className={`cc-btn flex-1 ${mode === 'register' ? 'bg-forest text-white' : 'border border-line bg-white text-ink'}`}
          onClick={() => changeMode('register')}
          type="button"
        >
          Create account
        </button>
      </div>
      <form className="space-y-5" onSubmit={submit}>
        {mode === 'register' ? (
          <>
            <Field label="Name">
              <input
                autoComplete="name"
                className="cc-input"
                id={`${idPrefix}-name`}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                value={form.name}
              />
            </Field>
            <Field label="Phone" hint={phoneError ? undefined : '10 digits, optionally prefixed with 0, 91 or +91.'}>
              <input
                aria-describedby={`${idPrefix}-phone-error`}
                aria-invalid={Boolean(phoneError)}
                autoComplete="tel"
                className="cc-input"
                id={`${idPrefix}-phone`}
                inputMode="numeric"
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="9000000000"
                required
                type="tel"
                value={form.phone}
              />
              <span id={`${idPrefix}-phone-error`}>
                <FieldError message={phoneError} />
              </span>
            </Field>
          </>
        ) : null}
        <Field label="Email">
          <input
            aria-describedby={`${idPrefix}-email-error`}
            aria-invalid={Boolean(emailError)}
            autoComplete="email"
            className="cc-input"
            id={`${idPrefix}-email`}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
            type="email"
            value={form.email}
          />
          <span id={`${idPrefix}-email-error`}>
            <FieldError message={emailError} />
          </span>
        </Field>
        <Field label="Password" hint={mode === 'register' ? 'At least 8 characters.' : undefined}>
          <input
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            className="cc-input"
            id={`${idPrefix}-password`}
            minLength={mode === 'register' ? 8 : 1}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
            type="password"
            value={form.password}
          />
        </Field>
        {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : null}
        <button className="cc-btn-primary w-full" disabled={busy} type="submit">
          {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <p className="text-xs text-ink/70">Password-based accounts use the existing local session. No OTP is used.</p>
    </div>
  );
}
