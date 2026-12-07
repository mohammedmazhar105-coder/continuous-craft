import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../../api.js';
import {
  Badge,
  DetailsToggle,
  Field,
  Notice,
  Panel,
  RecordList,
  asList,
  dateOf,
  pick,
  shortId,
  text,
  useResource,
} from '../../shared/DashboardUI.jsx';
import { DEFAULT_VERIFICATION_DECISION, VERIFICATION_DECISIONS } from './decisionValues.js';

const CHECKLIST = [
  ['phoneVerified', 'Phone verified'],
  ['idVerified', 'ID proof checked'],
  ['siteVisit', 'Site visit completed'],
  ['referencesChecked', 'References checked'],
  ['completedJobsVerified', 'Completed jobs verified'],
];

function query(status, level) {
  const params = new URLSearchParams();
  if (status && status !== 'all') params.set('status', status);
  if (level && level !== 'all') params.set('level', level);
  const value = params.toString();
  return value ? `?${value}` : '';
}

function checklistFrom(profile) {
  const raw = profile?.checklist || {};
  const source = Array.isArray(raw) ? Object.fromEntries(raw.map((key) => [key, true])) : raw;
  return Object.fromEntries(CHECKLIST.map(([key]) => [key, Boolean(source[key])]));
}

export default function AdminVerification() {
  const [status, setStatus] = useState('all');
  const [level, setLevel] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [decision, setDecision] = useState(DEFAULT_VERIFICATION_DECISION);
  const [levelValue, setLevelValue] = useState('1');
  const [notes, setNotes] = useState('');
  const [checklist, setChecklist] = useState(checklistFrom(null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const queue = useResource(useCallback(() => api(`/admin/verification/contractors${query(status, level)}`), [status, level]));
  const history = useResource(
    useCallback(() => (selectedId ? api(`/admin/verification/${selectedId}/history`) : Promise.resolve(null)), [selectedId])
  );

  const rows = asList(queue.data?.contractors || queue.data?.items || queue.data);
  const selected = rows.find((item) => String(item?.id) === String(selectedId)) || null;

  useEffect(() => {
    if (selected && !queue.loading) {
      setChecklist(checklistFrom(selected));
      setLevelValue(String(pick(selected, ['verificationLevel', 'level'], 1)));
    }
  }, [selectedId, queue.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(success);
      await Promise.all([queue.reload(), history.reload()]);
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision(event) {
    event.preventDefault();
    if (!selected) return;
    const option = VERIFICATION_DECISIONS.find((item) => item.value === decision);
    if (option?.requiresNotes && !notes.trim()) {
      setError('Add notes before rejecting or requesting information.');
      return;
    }
    await run(
      () => apiJson(`/admin/verification/contractors/${selected.id}`, 'POST', {
        level: Number(levelValue),
        decision,
        checklist,
        notes: notes.trim(),
      }),
      `Verification decision recorded: ${decision.replace('_', ' ')}.`
    );
    setNotes('');
  }

  async function pauseRestore(kind) {
    if (!selected) return;
    const isPause = kind === 'pause';
    await run(
      () => apiJson(`/admin/approvals/contractor/${selected.id}`, 'POST', {
        decision: isPause ? 'pause' : 'resume',
        reason: isPause ? 'Contractor verification paused by admin' : 'Contractor verification restored by admin',
      }),
      isPause ? 'Contractor paused through the existing approval workflow.' : 'Contractor restored through the existing approval workflow.'
    );
  }

  async function setAccountStatus(statusValue) {
    const userId = pick(selected, ['userId', 'user.id'], '');
    if (!userId || userId === '—') {
      setError('No linked user id is available for this contractor.');
      return;
    }
    await run(
      () => apiJson(`/admin/users/${userId}/status`, 'POST', { status: statusValue, reason: 'Admin verification action' }),
      `Account status set to ${statusValue}.`
    );
  }

  async function toggleUdyamCheck() {
    if (!selected?.udyamNumber) return;
    await run(
      () => apiJson(`/admin/verification/contractors/${selected.id}/udyam-check`, 'POST', {
        checked: !selected.udyamChecked,
      }),
      selected.udyamChecked ? 'Udyam check cleared.' : 'Udyam number marked checked.'
    );
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <Panel title="Contractor verification queue" description="Private documents are shown only in this authorized admin view." loading={queue.loading} error={queue.error} empty={rows.length === 0} emptyMessage="No profiles match these filters.">
        <div className="cc-toolbar">
          <Field label="Status">
            <select className="cc-input" aria-label="Verification status filter" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              {['pending', 'approved', 'rejected', 'paused', 'under_review'].map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
            </select>
          </Field>
          <Field label="Level">
            <select className="cc-input" aria-label="Verification level filter" value={level} onChange={(event) => setLevel(event.target.value)}>
              <option value="all">All levels</option>
              <option value="0">Level 0</option>
              <option value="1">Level 1</option>
              <option value="2">Level 2</option>
              <option value="3">Level 3</option>
            </select>
          </Field>
        </div>
        <RecordList items={rows} emptyMessage="No profiles match these filters." render={(profile, index) => (
          <button
            className={`w-full text-left ${selectedId === profile?.id ? 'font-semibold text-secondary' : ''}`}
            onClick={() => setSelectedId(profile.id)}
            type="button"
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{text(pick(profile, ['businessName', 'name'], `Contractor ${shortId(profile?.id)}`))}</span>
              <Badge status={pick(profile, ['verificationStatus', 'approvalStatus', 'status'], '')} />
            </span>
            <span className="mt-1 block text-xs text-ink/70">Level {text(pick(profile, ['verificationLevel', 'level'], '—'))} · submitted {dateOf(pick(profile, ['submittedAt', 'createdAt'], null), true)}</span>
          </button>
        )} />
      </Panel>

      {selected ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Panel title={`Review ${text(pick(selected, ['businessName', 'name'], shortId(selected.id)))}`} description="Private details shown only to authorized admins.">
            <dl className="cc-facts text-sm">
              <div><dt className="text-xs text-ink/70">Business</dt><dd>{text(pick(selected, ['businessName', 'name'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Verification level</dt><dd>{text(pick(selected, ['verificationLevel', 'level'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Private phone</dt><dd>{text(pick(selected, ['phone'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Private UPI</dt><dd>{text(pick(selected, ['upiId'], '—'))}</dd></div>
              <div>
                <dt className="text-xs text-ink/70">Udyam number</dt>
                <dd>{text(pick(selected, ['udyamNumber'], '—'))}</dd>
                <dd className="mt-1 text-xs text-ink/70">
                  {selected.udyamChecked
                    ? `Checked${selected.udyamCheckedByEmail ? ` by ${selected.udyamCheckedByEmail}` : ''}${selected.udyamCheckedAt ? ` on ${dateOf(selected.udyamCheckedAt, true)}` : ''}`
                    : 'Not checked'}
                </dd>
                {selected.udyamNumber ? (
                  <button className="cc-btn-ghost mt-2 text-xs" disabled={busy} onClick={toggleUdyamCheck} type="button">
                    {selected.udyamChecked ? 'Clear Udyam check' : 'Mark Udyam checked'}
                  </button>
                ) : null}
              </div>
              <div><dt className="text-xs text-ink/70">Areas served</dt><dd>{text(pick(selected, ['areasServed'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Specialities</dt><dd>{text(pick(selected, ['specialities'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Private references</dt><dd>{text(pick(selected, ['references'], '—'))}</dd></div>
            </dl>
            <DetailsToggle label="View private documents metadata" value={{
              idProof: selected.idProof || selected.idProofUrl || selected.documents,
              notes: selected.adminNotes,
            }} />
            <div className="mt-5 border-t border-outline-variant pt-5">
              <h3 className="font-display text-lg">Verification checklist</h3>
              <fieldset className="mt-3 grid gap-2 sm:grid-cols-2">
                <legend className="sr-only">Verification checklist</legend>
                {CHECKLIST.map(([key, label]) => (
                  <label className="flex items-center gap-2 text-sm" key={key}>
                    <input checked={Boolean(checklist[key])} onChange={(event) => setChecklist({ ...checklist, [key]: event.target.checked })} type="checkbox" />
                    {label}
                  </label>
                ))}
              </fieldset>
              <form className="mt-5 space-y-4" onSubmit={submitDecision}>
                <Field label="Verification level">
                  <select className="cc-input" aria-label="Decision level" value={levelValue} onChange={(event) => setLevelValue(event.target.value)}>
                    <option value="0">Level 0 — not verified</option>
                    <option value="1">Level 1 — phone and ID checked</option>
                    <option value="2">Level 2 — site visit and references</option>
                    <option value="3">Level 3 — completed jobs verified</option>
                  </select>
                </Field>
                <Field label="Decision">
                  <select className="cc-input" aria-label="Verification decision" value={decision} onChange={(event) => setDecision(event.target.value)}>
                    {VERIFICATION_DECISIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Notes">
                  <textarea className="cc-input" rows="3" value={notes} onChange={(event) => setNotes(event.target.value)} />
                </Field>
                <button className="cc-btn-primary" disabled={busy} type="submit">Record decision</button>
              </form>
            </div>
          </Panel>

          <div className="space-y-6">
            <Panel title="Account controls" description="Uses the existing approval and user-status APIs.">
              <div className="flex flex-wrap gap-2">
                <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => pauseRestore('pause')} type="button">Pause</button>
                <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => pauseRestore('resume')} type="button">Restore</button>
                <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => setAccountStatus('suspended')} type="button">Suspend user</button>
                <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => setAccountStatus('active')} type="button">Restore user</button>
              </div>
              <p className="cc-note mt-3">Server-side authorization still applies; these controls do not bypass role checks.</p>
            </Panel>
            <Panel title="Decision history" loading={history.loading} error={history.error} empty={asList(history.data?.history || history.data).length === 0} emptyMessage="No verification decisions recorded.">
              <RecordList items={history.data?.history || history.data} emptyMessage="No verification decisions recorded." render={(entry, index) => (
                <>
                  <p className="text-sm">{text(pick(entry, ['decision', 'action', 'status'], 'Decision recorded'))}</p>
                  <p className="mt-1 text-xs text-ink/70">{dateOf(pick(entry, ['createdAt', 'at'], null), true)} · {text(pick(entry, ['actorEmail', 'adminEmail'], '—'))}</p>
                  {entry?.notes ? <p className="mt-1 text-xs text-ink/70">{text(entry.notes)}</p> : null}
                </>
              )} />
            </Panel>
          </div>
        </div>
      ) : <div className="cc-empty mt-6">Select a profile to review its private record.</div>}
    </div>
  );
}
