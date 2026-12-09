import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../api.js';
import {
  Badge,
  DataState,
  DetailsToggle,
  Field,
  Notice,
  Panel,
  ProposedFeesNotice,
  asList,
  dateOf,
  money,
  percent,
  pick,
  shortId,
  text,
  useResource,
} from '../shared/DashboardUI.jsx';

export const TRACKER_STAGES = [
  'Planned',
  'In progress',
  'Proof uploaded',
  'Approved',
  'Paid',
  'Issue raised',
  'Cancelled',
];

function reference(project) {
  return text(pick(project, ['reference', 'referenceNumber', 'projectReference', 'id'], shortId(project?.id)));
}

function contractorName(project) {
  return text(pick(project, ['contractorName', 'businessName'], pick(project?.contractor, ['businessName', 'name'], '—')));
}

function statusOf(milestone) {
  return String(pick(milestone, ['status'], ''));
}

function hasProof(milestone) {
  return asList(milestone?.proofs).length > 0 || Boolean(milestone?.proofCount);
}

function reachedStages(detail) {
  const project = detail?.project || {};
  const milestones = asList(detail?.milestones);
  const payments = asList(detail?.payments);
  const issues = asList(detail?.issues);
  return {
    Planned: Boolean(project.id),
    'In progress': milestones.some((item) => ['in_progress', 'submitted', 'approved', 'paid'].includes(statusOf(item))),
    'Proof uploaded': milestones.some(hasProof),
    Approved: milestones.some((item) => ['approved', 'paid'].includes(statusOf(item))),
    Paid: payments.length > 0 || milestones.some((item) => statusOf(item) === 'paid'),
    'Issue raised': issues.length > 0 || Boolean(pick(project, ['issueCount'], 0)),
    Cancelled: pick(project, ['status'], '') === 'cancelled',
  };
}

async function openProof(milestoneId, proofId) {
  const response = await fetch(`/api/homeowner/milestones/${milestoneId}/proof/${proofId}`, { credentials: 'include' });
  if (!response.ok) throw new Error('This proof is not available to your account.');
  const url = URL.createObjectURL(await response.blob());
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function Tracker({ detail }) {
  const reached = reachedStages(detail);
  return (
    <div className="cc-timeline" aria-label="Project tracker">
      {TRACKER_STAGES.map((stage) => (
        <span className="cc-stage" data-reached={Boolean(reached[stage])} data-stage={stage} key={stage}>
          {stage} · {reached[stage] ? 'recorded' : 'not recorded'}
        </span>
      ))}
    </div>
  );
}

function MilestoneCard({ milestone, project, feeSnapshot, busy, onAction }) {
  const status = statusOf(milestone);
  const [payment, setPayment] = useState(null);

  return (
    <li className="cc-record">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{text(pick(milestone, ['title', 'name'], 'Milestone'))}</p>
          <p className="mt-1 text-xs text-ink/70">
            Stage {text(pick(milestone, ['sequence'], '—'))} · {money(pick(milestone, ['amount'], null))} ·{' '}
            {asList(milestone.proofs).length} proof file(s)
          </p>
        </div>
        <Badge status={status} />
      </div>
      {milestone?.notes ? <p className="mt-2 text-xs text-ink/70">Progress note: {text(milestone.notes)}</p> : null}
      {milestone?.proofNotes ? <p className="mt-1 text-xs text-ink/70">Proof note: {text(milestone.proofNotes)}</p> : null}
      {asList(milestone.proofs).length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {asList(milestone.proofs).map((proof, index) => (
            <li key={proof?.id || index}>
              <button
                className="cc-btn-ghost text-xs"
                disabled={busy}
                onClick={() => onAction(() => openProof(milestone.id, proof.id), '')}
                type="button"
              >
                Review proof · {dateOf(pick(proof, ['createdAt'], null), true)} {proof?.caption ? `· ${text(proof.caption)}` : ''}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {status === 'submitted' ? (
        <button
          className="cc-btn-primary mt-3 text-xs"
          disabled={busy}
          onClick={() =>
            onAction(
              () => apiJson(`/homeowner/milestones/${milestone.id}/approve`, 'POST', { reason: 'Homeowner accepted the completed stage' }),
              'Milestone approved. A direct UPI payment reference can now be recorded.'
            )
          }
          type="button"
        >
          Approve milestone
        </button>
      ) : null}
      {status === 'approved' ? (
        payment?.milestoneId === milestone.id ? (
          <form
            className="mt-3 space-y-3 rounded-sm border border-outline-variant bg-surface-container-lowest p-4"
            onSubmit={(event) => {
              event.preventDefault();
              onAction(
                () =>
                  apiJson(`/homeowner/milestones/${milestone.id}/payment`, 'POST', {
                    amount: Number(payment.amount),
                    upiRef: payment.upiRef,
                    feeAcknowledged: payment.feeAcknowledged,
                  }),
                'Direct UPI reference recorded. No money was transferred by Continuous Craft.'
              ).then((ok) => { if (ok) setPayment(null); });
            }}
          >
            <p className="text-sm font-semibold">Record direct UPI payment</p>
            <Field label="Amount">
              <input className="cc-input" min="0" step="0.01" type="number" value={payment.amount}
                onChange={(event) => setPayment({ ...payment, amount: event.target.value })} />
            </Field>
            <Field label="UPI reference">
              <input className="cc-input" value={payment.upiRef}
                onChange={(event) => setPayment({ ...payment, upiRef: event.target.value })} />
            </Field>
            <label className="flex items-start gap-2 text-xs text-ink/70">
              <input type="checkbox" checked={payment.feeAcknowledged}
                onChange={(event) => setPayment({ ...payment, feeAcknowledged: event.target.checked })} />
              <span>
                {Number(pick(feeSnapshot, ['homeownerFeeRate'], NaN)) === 0 ? (
                  <>No platform fee applies to the homeowner. I acknowledge the disclosed contractor proposed fee ({percent(pick(feeSnapshot, ['contractorFeeRate'], null))}). Proposed fee, nothing is collected automatically. This records a reference only.</>
                ) : (
                  <>I acknowledge the disclosed homeowner ({percent(pick(feeSnapshot, ['homeownerFeeRate'], null))}) and contractor ({percent(pick(feeSnapshot, ['contractorFeeRate'], null))}) proposed fees. Proposed fee, nothing is collected automatically. This records a reference only.</>
                )}
              </span>
            </label>
            <div className="flex gap-2">
              <button className="cc-btn-primary text-xs" disabled={busy} type="submit">Record payment</button>
              <button className="cc-btn-ghost text-xs" onClick={() => setPayment(null)} type="button">Cancel</button>
            </div>
          </form>
        ) : (
          <button className="cc-btn-primary mt-3 text-xs" onClick={() => setPayment({ milestoneId: milestone.id, amount: String(milestone.amount ?? ''), upiRef: '', feeAcknowledged: false })} type="button">
            Record UPI payment
          </button>
        )
      ) : null}
      {project?.id ? <p className="mt-2 text-xs text-ink/70">Project {reference(project)}</p> : null}
    </li>
  );
}

/** Phase 6 project list + detail. Workflow mutations use the existing Phase 5 endpoints. */
export default function ProjectWorkspace({ projectId, onSelectProject }) {
  const [selected, setSelected] = useState(projectId || '');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [issueForm, setIssueForm] = useState({ title: '', description: '', milestoneId: '' });
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [copyNotice, setCopyNotice] = useState('');

  useEffect(() => {
    if (projectId) setSelected(projectId);
  }, [projectId]);

  const projectsResource = useResource(useCallback(() => api('/homeowner/projects'), []));
  const detailResource = useResource(
    useCallback(() => (selected ? api(`/homeowner/projects/${selected}/detail`) : Promise.resolve(null)), [selected])
  );

  const projects = asList(projectsResource.data?.projects || projectsResource.data);
  const filtered = projects.filter((project) => {
    if (statusFilter !== 'all' && pick(project, ['status'], '') !== statusFilter) return false;
    if (!search.trim()) return true;
    return [reference(project), contractorName(project), pick(project, ['title'], '')].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });

  const detail = detailResource.data || {};
  const milestones = asList(detail.milestones);
  const payments = asList(detail.payments);
  const fees = asList(detail.fees);
  const issues = asList(detail.issues);
  const reviews = asList(detail.reviews);
  const threads = asList(detail.threads);
  const history = asList(detail.history);
  const agreement = detail.agreement || null;
  const project = detail.project || null;
  const remaining = milestones.filter((item) => !['paid', 'approved'].includes(statusOf(item)));

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (success) setNotice(success);
      await Promise.all([projectsResource.reload(), detailResource.reload()]);
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function choose(id) {
    setSelected(id);
    if (onSelectProject) onSelectProject(id);
  }

  async function copyContractorUpi() {
    const upi = project?.contractor?.upiId;
    if (!upi) return;
    try {
      await navigator.clipboard.writeText(upi);
      setCopyNotice('UPI ID copied.');
    } catch {
      setCopyNotice('Copy failed. Select the UPI ID and copy it manually.');
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />

      <Panel title="My projects" description="Accepted projects from the existing homeowner project record." loading={projectsResource.loading} error={projectsResource.error} empty={projects.length === 0} emptyMessage="No accepted projects yet.">
        <div className="cc-toolbar">
          <Field label="Search">
            <input className="cc-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Reference or contractor" />
          </Field>
          <Field label="Status">
            <select className="cc-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              {Array.from(new Set(projects.map((item) => pick(item, ['status'], '')).filter(Boolean))).map((status) => (
                <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </Field>
        </div>
        {filtered.length === 0 ? <div className="cc-empty mt-4">No projects match these filters.</div> : null}
        {filtered.length > 0 ? (
          <ul className="mt-4 space-y-3">
            {filtered.map((item, index) => (
              <li key={item?.id || index}>
                <button
                  className={`w-full rounded-sm border p-4 text-left ${selected === item?.id ? 'border-secondary bg-secondary-container/30' : 'border-outline-variant bg-surface-container-lowest'}`}
                  onClick={() => choose(item.id)}
                  type="button"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{text(pick(item, ['title', 'briefTitle'], reference(item)))}</span>
                    <Badge status={pick(item, ['status'], '')} />
                  </span>
                  <span className="mt-2 block text-xs text-ink/70">
                    Ref {reference(item)} · {contractorName(item)} · agreed {money(pick(item, ['agreedAmount', 'amount'], null))}
                  </span>
                  <span className="mt-1 block text-xs text-ink/70">
                    Progress {text(pick(item, ['progress', 'progressPercent'], '—'))} · next milestone{' '}
                    {text(pick(item, ['nextMilestone', 'nextMilestoneTitle'], pick(item?.nextMilestone, ['title'], '—')))} · payment{' '}
                    {text(pick(item, ['paymentStatus'], '—'))}
                  </span>
                  <span className="mt-1 block text-xs text-ink/70">Last activity {dateOf(pick(item, ['lastActivityAt', 'updatedAt'], null), true)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>

      {!selected ? <div className="cc-empty">Select a project to open its tracker and detail record.</div> : null}

      {selected ? (
        <Panel
          title={project ? `Project ${reference(project)}` : 'Project detail'}
          description="Timeline derived from recorded milestones, payments, issues and agreement state."
          loading={detailResource.loading}
          error={detailResource.error}
        >
          <Tracker detail={detail} />

          {project?.contractor?.upiId ? (
            <section className="mt-6 rounded-sm border border-outline-variant bg-surface-container-lowest p-4" aria-label="Contractor UPI ID">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg">Contractor UPI ID</h3>
                  <p className="mt-1 break-all font-mono text-sm">{project.contractor.upiId}</p>
                </div>
                <button className="cc-btn-ghost text-xs" onClick={copyContractorUpi} type="button">
                  Copy UPI ID
                </button>
              </div>
              {copyNotice ? <p className="mt-2 text-xs text-forest">{copyNotice}</p> : null}
              <p className="cc-note mt-3">
                You pay the contractor directly. Continuous Craft does not handle your money.
              </p>
            </section>
          ) : null}

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section>
              <h3 className="font-display text-lg">Accepted scope &amp; agreement</h3>
              {agreement ? (
                <div className="mt-3 space-y-3 text-sm">
                  <dl className="cc-facts">
                    <div><dt className="text-xs text-ink/70">Version</dt><dd>{text(pick(agreement, ['version'], '—'))}</dd></div>
                    <div><dt className="text-xs text-ink/70">Status</dt><dd><Badge status={pick(agreement, ['status'], '')} /></dd></div>
                    <div><dt className="text-xs text-ink/70">Agreed amount</dt><dd>{money(pick(agreement, ['agreedAmount'], null))}</dd></div>
                    <div><dt className="text-xs text-ink/70">Timeline</dt><dd>{text(pick(agreement, ['timeline'], '—'))}</dd></div>
                  </dl>
                  <p className="text-xs text-ink/70">Included scope: {text(pick(agreement, ['scopeSummary', 'includedWork'], '—'))}</p>
                  <p className="text-xs text-ink/70">Exclusions: {text(pick(agreement, ['exclusions'], '—'))}</p>
                  {pick(agreement, ['status'], '') === 'accepted' ? (
                    <p className="cc-note">Accepted agreements are immutable here. Any change requires a new version accepted by both parties.</p>
                  ) : null}
                  <DetailsToggle label="View agreement snapshots" value={{
                    scope: agreement.scopeSnapshot,
                    quote: agreement.quoteSnapshot,
                    stages: agreement.stageSnapshot,
                  }} />
                </div>
              ) : <div className="cc-empty mt-3">No agreement is recorded for this project.</div>}
            </section>

            <section>
              <h3 className="font-display text-lg">Handover &amp; remaining stages</h3>
              <div className="mt-3 space-y-3 text-sm">
                <p>Handover status: {text(pick(project, ['handoverStatus', 'handoverState'], '—'))}</p>
                <p>Handover recorded: {dateOf(pick(project, ['handoverAt', 'completedAt'], null), true)}</p>
                <p>Remaining stages: {remaining.length ? remaining.map((item) => text(pick(item, ['title', 'name'], `Stage ${item.sequence || ''}`))).join(', ') : 'None recorded'}</p>
                <p>Fee snapshot: {text(pick(detail, ['feeSnapshot', 'fees'], '—'))}</p>
              </div>
              <div className="mt-3"><ProposedFeesNotice homeownerFeeRate={pick(detail?.feeSnapshot || agreement, ['homeownerFeeRate'], undefined)} contractorFeeRate={pick(detail?.feeSnapshot || agreement, ['contractorFeeRate'], undefined)} /></div>
            </section>
          </div>

          <section className="mt-8">
            <h3 className="font-display text-lg">Milestones</h3>
            {milestones.length === 0 ? <div className="cc-empty mt-3">No milestones have been created yet.</div> : (
              <ul className="mt-3 space-y-3">
                {milestones.map((milestone, index) => (
                  <MilestoneCard key={milestone?.id || index} milestone={milestone} project={project}
                    feeSnapshot={detail.feeSnapshot || agreement?.feeSnapshot} busy={busy} onAction={run} />
                ))}
              </ul>
            )}
          </section>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section>
              <h3 className="font-display text-lg">Payment records</h3>
              {payments.length === 0 ? <div className="cc-empty mt-3">No payment records yet.</div> : (
                <ul className="mt-3 space-y-3">
                  {payments.map((payment, index) => (
                    <li className="cc-record" key={payment?.id || index}>
                      <p className="font-semibold">{money(pick(payment, ['amount'], null))} · UPI {text(pick(payment, ['upiRef', 'upiReference'], '—'))}</p>
                      <p className="mt-1 text-xs text-ink/70">Stage {text(pick(payment, ['milestoneId'], '—'))} · recorded {dateOf(pick(payment, ['createdAt'], null), true)}</p>
                      <p className="mt-1 text-xs text-ink/70">Homeowner record: <Badge status={pick(payment, ['status'], '')} /></p>
                      <p className="mt-1 text-xs text-ink/70">
                        Contractor confirmation:{' '}
                        {payment?.confirmation
                          ? `${text(pick(payment.confirmation, ['status'], 'recorded'))}${payment.confirmation.note ? ` · ${text(payment.confirmation.note)}` : ''}`
                          : 'Not confirmed by contractor'}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="font-display text-lg">Fee records</h3>
              {fees.length === 0 ? <div className="cc-empty mt-3">No fee records yet.</div> : (
                <ul className="mt-3 space-y-3">
                  {fees.map((fee, index) => (
                    <li className="cc-record" key={fee?.id || index}>
                      <p className="font-semibold">{text(pick(fee, ['payerRole'], 'Fee'))} · {money(pick(fee, ['amount'], null))}</p>
                      <p className="mt-1 text-xs text-ink/70">Status <Badge status={pick(fee, ['status'], '')} /> · {text(pick(fee, ['feeType', 'kind'], 'Recorded fee'))}</p>
                      {fee?.correctsId ? <p className="mt-1 text-xs text-brass">Corrects fee {shortId(fee.correctsId)}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section>
              <h3 className="font-display text-lg">Issues &amp; resolution</h3>
              {issues.length === 0 ? <div className="cc-empty mt-3">No issues raised for this project.</div> : (
                <ul className="mt-3 space-y-3">
                  {issues.map((issue, index) => (
                    <li className="cc-record" key={issue?.id || index}>
                      <div className="flex flex-wrap justify-between gap-2">
                        <p className="font-semibold">{text(pick(issue, ['title'], 'Issue'))}</p>
                        <Badge status={pick(issue, ['status'], '')} />
                      </div>
                      <p className="mt-1 text-xs text-ink/70">{text(pick(issue, ['description'], '—'))}</p>
                      {issue?.resolution ? <p className="mt-1 text-xs text-forest">Resolution: {text(issue.resolution)}</p> : null}
                      {issue?.frozenMilestoneState ? <p className="mt-1 text-xs text-ink/70">Frozen milestone state: {text(issue.frozenMilestoneState)}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-4 space-y-3 rounded-sm border border-outline-variant p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!issueForm.title.trim() || !issueForm.description.trim()) {
                    setError('Add a title and description before raising an issue.');
                    return;
                  }
                  run(
                    () => apiJson(`/homeowner/projects/${selected}/issues`, 'POST', {
                      title: issueForm.title.trim(),
                      description: issueForm.description.trim(),
                      ...(issueForm.milestoneId ? { milestoneId: issueForm.milestoneId } : {}),
                    }),
                    'Issue recorded for Continuous Craft review.'
                  ).then((ok) => { if (ok) setIssueForm({ title: '', description: '', milestoneId: '' }); });
                }}
              >
                <p className="text-sm font-semibold">Raise a project issue</p>
                <Field label="Title"><input className="cc-input" value={issueForm.title} onChange={(event) => setIssueForm({ ...issueForm, title: event.target.value })} /></Field>
                <Field label="Description"><textarea className="cc-input" rows="2" value={issueForm.description} onChange={(event) => setIssueForm({ ...issueForm, description: event.target.value })} /></Field>
                <Field label="Milestone (optional)">
                  <select className="cc-input" value={issueForm.milestoneId} onChange={(event) => setIssueForm({ ...issueForm, milestoneId: event.target.value })}>
                    <option value="">Project-level issue</option>
                    {milestones.map((milestone, index) => (
                      <option key={milestone?.id || index} value={milestone?.id || ''}>{text(pick(milestone, ['title', 'name'], 'Milestone'))}</option>
                    ))}
                  </select>
                </Field>
                <button className="cc-btn-ghost" disabled={busy} type="submit">Raise issue</button>
              </form>
            </section>

            <div className="space-y-6">
              <section>
                <h3 className="font-display text-lg">History &amp; progress notes</h3>
                <DataState loading={false} error="" empty={history.length === 0} emptyMessage="No history recorded.">
                  <ol className="mt-3 space-y-2">
                    {history.map((entry, index) => (
                      <li className="cc-record" key={entry?.id || index}>
                        <p className="text-sm">
                          {entry?.toStatus
                            ? `${entry.fromStatus ? `${text(entry.fromStatus)} → ` : ''}${text(entry.toStatus)}`
                            : text(pick(entry, ['description', 'action', 'title'], 'Status change'))}
                        </p>
                        <p className="mt-1 text-xs text-ink/70">
                          {entry?.actorName ? `${text(entry.actorName)}${entry?.actorRole ? ` · ${text(entry.actorRole)}` : ''} · ` : ''}
                          {dateOf(pick(entry, ['changedAt', 'createdAt', 'at'], null), true)}
                          {entry?.reason ? ` · ${text(entry.reason)}` : entry?.note ? ` · ${text(entry.note)}` : ''}
                        </p>
                      </li>
                    ))}
                  </ol>
                </DataState>
              </section>
              <section>
                <h3 className="font-display text-lg">Reviews</h3>
                {reviews.length === 0 ? <div className="cc-empty mt-3">No reviews recorded for this project.</div> : (
                  <ul className="mt-3 space-y-2">
                    {reviews.map((review, index) => (
                      <li className="cc-record" key={review?.id || index}>
                        <p className="text-sm">Rating {text(pick(review, ['rating'], '—'))} · moderation <Badge status={pick(review, ['moderationStatus', 'status'], '')} /></p>
                        <p className="mt-1 text-xs text-ink/70">{text(pick(review, ['comment'], '—'))}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section>
                <h3 className="font-display text-lg">Message threads</h3>
                {threads.length === 0 ? <div className="cc-empty mt-3">No threads linked to this project.</div> : (
                  <ul className="mt-3 space-y-2">
                    {threads.map((thread, index) => (
                      <li className="cc-record" key={thread?.id || index}>
                        <p className="text-sm">{text(pick(thread, ['subject', 'title'], 'Project thread'))}</p>
                        <p className="mt-1 text-xs text-ink/70">Thread {shortId(thread?.id)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
