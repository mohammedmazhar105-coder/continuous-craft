import { useState } from 'react';
import { apiJson } from '../api.js';
import { Field, Notice, Panel } from './DashboardUI.jsx';

const emptyForm = { currentPassword: '', newPassword: '', confirmPassword: '' };

export function ChangePasswordPanel({ onChanged, logout, busy = false }) {
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (form.newPassword.length < 8) {
      setError('The new password must be at least 8 characters.');
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError('The new password and confirmation do not match.');
      return;
    }
    if (form.newPassword === form.currentPassword) {
      setError('The new password must be different from the current password.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiJson('/auth/change-password', 'POST', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setForm(emptyForm);
      setNotice('Password updated. Other sessions for this account were signed out.');
      await onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not update the password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Change password" description="Use at least 8 characters. Changing it signs out other sessions.">
      <Notice error={error} notice={notice} />
      <form className="mt-4 space-y-4" onSubmit={submit}>
        <Field label="Current password">
          <input
            autoComplete="current-password"
            className="cc-input"
            onChange={(event) => setForm({ ...form, currentPassword: event.target.value })}
            required
            type="password"
            value={form.currentPassword}
          />
        </Field>
        <Field label="New password">
          <input
            autoComplete="new-password"
            className="cc-input"
            minLength="8"
            onChange={(event) => setForm({ ...form, newPassword: event.target.value })}
            required
            type="password"
            value={form.newPassword}
          />
        </Field>
        <Field label="Confirm new password">
          <input
            autoComplete="new-password"
            className="cc-input"
            minLength="8"
            onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })}
            required
            type="password"
            value={form.confirmPassword}
          />
        </Field>
        <div className="flex flex-wrap gap-3">
          <button className="cc-btn-primary" disabled={saving || busy} type="submit">
            {saving ? 'Saving…' : 'Save new password'}
          </button>
          {logout ? <button className="cc-btn-ghost" onClick={logout} type="button">Sign out</button> : null}
        </div>
      </form>
    </Panel>
  );
}

export function ChangePasswordScreen({ session, onChanged, logout }) {
  return (
    <main className="mx-auto w-full max-w-xl px-6 py-16">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Continuous Craft</p>
      <h1 className="mt-3 font-display text-3xl text-ink">Set a new password</h1>
      <p className="mt-2 text-sm text-ink/70">
        {session?.email ? `${session.email} · ` : ''}
        A temporary password was issued for this account. Choose a new password before continuing.
      </p>
      <div className="mt-8">
        <ChangePasswordPanel onChanged={onChanged} />
      </div>
      {logout ? (
        <button className="cc-btn-ghost mt-6" onClick={logout} type="button">Sign out</button>
      ) : null}
    </main>
  );
}

export default ChangePasswordPanel;
