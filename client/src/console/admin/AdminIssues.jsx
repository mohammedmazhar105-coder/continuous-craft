import { useCallback, useState } from 'react';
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
  money,
  pick,
  shortId,
  text,
  useResource,
} from '../../shared/DashboardUI.jsx';
import { DEFAULT_ISSUE_DECISION, ISSUE_DECISIONS } from './decisionValues.js';

function query(status) {
  return status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
}

export default function AdminIssues() {
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [assign, setAssign] = useState({ adminId: '' });
  const [decision, setDecision] = useState({ decision: DEFAULT_ISSUE_DECISION, reason: '', amount: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const issues = useResource(useCallback(() => api(`/admin/issues${query(status)}`), [status]));
  const rows = asList(issues.data?.issues || issues.data?.items || issues.data);
  const selected = rows.find((item) => String(item?.id) === String(selectedId)) || null;

  const projectDetail = useResource(
    useCallback(() => (selected?.projectId ? api(`/admin/projects/${selected.projectId}/detail`) : Promise.resolve(null)), [selected?.projectId])
  );
  const projectData = projectDetail.data || {};
  const frozen = pick(selected, ['frozenMilestoneState'], pick(projectData, ['frozenMilestoneState'], '—'));

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(success);
      await issues.reload();
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function assignIssue(event) {
    event.preventDefault();
    if (!assign.adminId.trim()) {
      setError('Enter an admin id before assigning.');
      return;
    }
    const ok = await run(
      () => apiJson(`/admin/issues/${selected.id}/assign`, 'POST', { adminId: assign.adminId.trim() }),
      'Issue assigned.'
    );
    if (ok) setAssign({ adminId: '' });
  }

  async function recordDecision(event) {
    event.preventDefault();
    if (!decision.reason.trim()) {
      setError('A reason is required for issue decisions.');
      return;
    }
    const payload = { decision: decision.decision, reason: decision.reason.trim() };
    if (decision.decision === 'part_payment') {
      if (!decision.amount || !Number.isFinite(Number(decision.amount))) {
        setError('Enter the part-payment amount.');
        return;
      }
      payload.amount = Number(decision.amount);
    }
    const ok = await run(
      () => apiJson(`/admin/issues/${selected.id}/decision`, 'POST', payload),
      `Decision recorded: ${decision.decision.replaceAll('_', ' ')}.`
    );
    if (ok) setDecision({ decision: DEFAULT_ISSUE_DECISION, reason: '', amount: '' });
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <Panel title="Issues &amp; disputes" description="Assignment and decisions are recorded through the API; frozen milestone state is shown from the project record." loading={issues.loading} error={issues.error} empty={rows.length === 0} emptyMessage="No issues match this filter.">
        <div className="cc-toolbar">
          <Field label="Status">
            <select aria-label="Issue status filter" className="cc-input" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              {['open', 'in_progress', 'awaiting_recheck', 'resolved', 'closed'].map((value) => (
                <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </Field>
        </div>
        {rows.length === 0 ? null : (
          <ul className="mt-4 space-y-3">
            {rows.map((issue, index) => (
              <li key={issue?.id || index}>
                <button
                  className={`w-full rounded-sm border p-4 text-left ${selectedId === issue?.id ? 'border-secondary bg-secondary-container/30' : 'border-outline-variant bg-surface-container-lowest'}`}
                  onClick={() => setSelectedId(issue.id)}
                  type="button"
                >
                  <span className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold">{text(pick(issue, ['title'], 'Issue'))}</span>
                    <Badge status={pick(issue, ['status'], '')} />
                  </span>
                  <span className="mt-1 block text-xs text-ink/60">
                    Project {shortId(pick(issue, ['projectId'], '—'))} · milestone {shortId(pick(issue, ['milestoneId'], '—'))} · raised by{' '}
                    {text(pick(issue, ['raisedBy', 'raiserName'], '—'))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {selected ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Panel title={text(pick(selected, ['title'], 'Issue'))} loading={projectDetail.loading && Boolean(selected.projectId)} error={projectDetail.error}>
            <dl className="cc-facts text-sm">
              <div><dt className="text-xs text-ink/50">Status</dt><dd><Badge status={pick(selected, ['status'], '')} /></dd></div>
              <div><dt className="text-xs text-ink/50">Project</dt><dd>{shortId(pick(selected, ['projectId'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/50">Milestone</dt><dd>{shortId(pick(selected, ['milestoneId'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/50">Raised by</dt><dd>{text(pick(selected, ['raisedBy', 'raiserName'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/50">Assigned admin</dt><dd>{text(pick(selected, ['assignedAdminId', 'assignedAdmin?.email'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/50">Raised at</dt><dd>{dateOf(pick(selected, ['createdAt'], null), true)}</dd></div>
              <div><dt className="text-xs text-ink/50">Frozen milestone state</dt><dd>{text(frozen)}</dd></div>
            </dl>
            <p className="mt-4 text-sm">{text(pick(selected, ['description'], '—'))}</p>
            <p className="mt-2 text-xs text-ink/60">Scope: {text(pick(selected, ['scope'], pick(projectData, ['agreement', 'scopeSummary'], '—')))}</p>
            {asList(selected.proofs).length ? (
              <ul className="mt-3 space-y-1 text-xs text-ink/60">
                {asList(selected.proofs).map((proof, index) => (
                  <li key={proof?.id || index}>Proof {shortId(proof?.id)} · {text(pick(proof, ['caption'], 'No caption'))} · {dateOf(pick(proof, ['createdAt'], null), true)}</li>
                ))}
              </ul>
            ) : null}
            <DetailsToggle label="View evidence and relevant messages" value={{
              evidence: selected.evidence || selected.messages || selected.attachments,
              decisionHistory: selected.decisionHistory || selected.history,
            }} />
            <div className="mt-6">
              <h3 className="font-display text-lg">Decision history</h3>
              <RecordList items={selected.decisionHistory || selected.history} emptyMessage="No decisions recorded yet." render={(entry, index) => (
                <>
                  <p className="text-sm">{text(pick(entry, ['decision', 'action'], 'Decision'))} · {text(pick(entry, ['reason'], '—'))}</p>
                  <p className="mt-1 text-xs text-ink/50">{dateOf(pick(entry, ['createdAt', 'at'], null), true)} {entry?.amount ? `· ${money(entry.amount)}` : ''}</p>
                </>
              )} />
            </div>
          </Panel>

          <div className="space-y-6">
            <Panel title="Assign admin">
              <form className="space-y-4" onSubmit={assignIssue}>
                <Field label="Admin id">
                  <input aria-label="Admin id" className="cc-input" value={assign.adminId} onChange={(event) => setAssign({ ...assign, adminId: event.target.value })} />
                </Field>
                <button className="cc-btn-primary" disabled={busy} type="submit">Assign</button>
              </form>
            </Panel>
            <Panel title="Record decision" description="Fix and recheck, part payment, or cancel stage with a reason.">
              <form className="space-y-4" onSubmit={recordDecision}>
                <Field label="Decision">
                  <select aria-label="Issue decision" className="cc-input" value={decision.decision} onChange={(event) => setDecision({ ...decision, decision: event.target.value })}>
                    {ISSUE_DECISIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </Field>
                {decision.decision === 'part_payment' ? (
                  <Field label="Amount">
                    <input aria-label="Part payment amount" className="cc-input" min="0" step="0.01" type="number" value={decision.amount}
                      onChange={(event) => setDecision({ ...decision, amount: event.target.value })} />
                  </Field>
                ) : null}
                <Field label="Reason">
                  <textarea aria-label="Decision reason" className="cc-input" rows="3" value={decision.reason} onChange={(event) => setDecision({ ...decision, reason: event.target.value })} />
                </Field>
                <button className="cc-btn-primary" disabled={busy} type="submit">Record decision</button>
              </form>
            </Panel>
          </div>
        </div>
      ) : <div className="cc-empty mt-6">Select an issue to see evidence and record a decision.</div>}
    </div>
  );
}
