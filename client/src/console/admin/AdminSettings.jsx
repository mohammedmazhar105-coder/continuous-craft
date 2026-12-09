import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../../api.js';
import { Badge, Notice, Panel, RecordList, asList, dateOf, pick, safeJson, text, useResource } from '../../shared/DashboardUI.jsx';

const ALLOWED = [
  { key: 'approvalWindowDays', label: 'Approval window (days)', type: 'number' },
  { key: 'homeownerFeeRate', label: 'Homeowner platform fee rate (0-0.30)', type: 'number', step: '0.01', hint: 'Example: 0 for 0%, 0.05 for 5%. Applies only to new agreements.' },
  { key: 'contractorFeeRate', label: 'Contractor platform fee rate (0-0.30)', type: 'number', step: '0.01', hint: 'Example: 0.10 for 10%. Applies only to new agreements.' },
  { key: 'notificationDefaults', label: 'Notification defaults', type: 'json' },
  { key: 'operationalNotes', label: 'Operational notes', type: 'text' },
  { key: 'proposedFeeDefaults', label: 'Legacy proposed fee defaults (display only)', type: 'json' },
];

function normalize(payload) {
  const rows = Array.isArray(payload) ? payload : (payload?.settings || []);
  return Object.fromEntries(asList(rows).map((item) => [item.key, item.value]));
}

function displayValue(value) {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'object') return safeJson(value);
  return text(value);
}

export default function AdminSettings() {
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const settings = useResource(useCallback(() => api('/admin/settings'), []));
  const audit = useResource(useCallback(() => api('/admin/audit-logs?targetType=setting'), []));
  const values = normalize(settings.data);

  useEffect(() => {
    setForm(Object.fromEntries(ALLOWED.map(({ key }) => [key, displayValue(values[key])])));
  }, [settings.data]); // eslint-disable-line react-hooks/exhaustive-deps

  function parseValue(key, raw) {
    const kind = ALLOWED.find((item) => item.key === key)?.type;
    if (kind === 'number') return Number(raw);
    if (kind === 'json') {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') throw new Error(`${key} must be a JSON object or array.`);
      return parsed;
    }
    return String(raw);
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = ALLOWED.map(({ key }) => ({ key, value: parseValue(key, form[key]) }));
      await apiJson('/admin/settings', 'PUT', { settings: payload });
      setNotice('Allowed settings saved. Audit history refreshed.');
      settings.reload();
      audit.reload();
    } catch (err) {
      setError(err.message || 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
      <Notice error={error} notice={notice} />
      <Panel title="Settings" description="Only supported allowlisted keys can be edited. Environment and configuration secrets are never read or displayed." loading={settings.loading} error={settings.error}>
        <form className="space-y-5" onSubmit={save}>
          {ALLOWED.map(({ key, label, type, step, hint }) => (
            <label className="block" key={key}>
              <span className="cc-label">{label}</span>
              {type === 'number' ? (
                <input className="cc-input" type="number" step={step || '1'} value={form[key] ?? ''} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
              ) : type === 'json' ? (
                <textarea className="cc-input" rows="4" value={form[key] ?? ''} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
              ) : (
                <input className="cc-input" value={form[key] ?? ''} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
              )}
              {hint ? <span className="mt-1 block text-xs text-ink/60">{hint}</span> : null}
            </label>
          ))}
          <button className="cc-btn-primary" disabled={busy} type="submit">Save allowed settings</button>
        </form>
        <div className="cc-fee-notice mt-6">
          <p className="font-semibold">Fee rate changes apply only to new agreements</p>
          <p className="mt-1 text-xs text-ink/70">
            Homeowner and contractor platform fee rates are stored as decimals (for example 0.05 = 5%). Changing them updates
            only agreements created after the change. Accepted agreements, recorded fee rows, and payment records keep their
            original snapshot values.
          </p>
        </div>
      </Panel>

      <Panel title="Settings audit history" loading={audit.loading} error={audit.error} empty={asList(audit.data?.logs || audit.data).length === 0} emptyMessage="No setting changes recorded.">
        <RecordList items={audit.data?.logs || audit.data} emptyMessage="No setting changes recorded." render={(entry, index) => (
          <>
            <p className="text-sm">{text(pick(entry, ['action', 'event'], 'Change recorded'))} <Badge status={pick(entry, ['targetType'], '')} /></p>
            <p className="mt-1 text-xs text-ink/70">{dateOf(pick(entry, ['createdAt', 'timestamp', 'at'], null), true)} · {text(pick(entry, ['actorEmail', 'actorId'], '—'))}</p>
            {entry?.before ? <pre className="cc-details">{safeJson(entry.before)}</pre> : null}
            {entry?.after ? <pre className="cc-details">{safeJson(entry.after)}</pre> : null}
          </>
        )} />
      </Panel>
    </div>
  );
}
