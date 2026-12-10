import { useEffect, useState } from 'react';
import { api, apiJson } from '../api.js';

export default function ContractorPlatformTermsGate({ onAccepted }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/contractor/platform-terms').then((d) => { if (alive) setStatus(d); }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, []);

  async function accept() {
    setBusy(true); setError('');
    try {
      await apiJson('/contractor/platform-terms/accept', 'POST', {});
      onAccepted();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  if (error) return <main className="p-10"><p className="rounded-sm bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{error}</p></main>;
  if (!status) return <main className="p-10 text-sm text-ink/70">Loading...</main>;
  if (status.accepted) return null;

  return (
    <main className="cc-shell max-w-3xl py-16">
      <p className="cc-kicker">One-time confirmation</p>
      <h1 className="cc-display mt-4">Contractor platform terms</h1>
      <p className="mt-4 text-sm text-ink/70">Please review and accept these platform terms before using the contractor workspace. This records the version and acceptance time.</p>
      <div className="cc-card mt-8 p-6">
        <p className="text-xs text-ink/60">Version: {status.version}</p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-ink/80">
          {(status.terms || []).map((t) => <li key={t}>{t}</li>)}
        </ul>
        <button className="cc-btn-primary mt-6" disabled={busy} onClick={accept} type="button">{busy ? 'Saving...' : 'Accept platform terms'}</button>
      </div>
    </main>
  );
}