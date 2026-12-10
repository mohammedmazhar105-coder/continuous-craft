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
import { PAYMENT_WORDING, milestoneStatusLabel } from '../shared/paymentWording.js';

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
    'In progress': milestones.some((item) => ['in_progress', 'submitted', 'completed_pending_approval', 'approved', 'released', 'paid'].includes(statusOf(item))),
    'Proof uploaded': milestones.some(hasProof),
    Approved: milestones.some((item) => ['approved', 'released', 'paid'].includes(statusOf(item))),
    Paid: payments.length > 0 || milestones.some((item) => ['released', 'paid', 'funded'].includes(statusOf(item))),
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
          {stage}  {reached[stage] ? 'recorded' : 'not recorded'}
        </span>
      ))}
    </div>
  );
}

function latestByType(entries, type) {
  return asList(entries).find((entry) => entry?.type === type) || null;
}

function MilestoneCard({ milestone, project, feeSnapshot, ledgerEntries, busy, onAction }) {
  const status = statusOf(milestone);
  const releaseHeld = status === 'approved' && asList(project?.issues).some(
    (item) => item?.milestoneId === milestone.id && ['open', 'in_progress'].includes(String(item?.status))
  );
  const [issueOpen, setIssueOpen] = useState(false);
  const [issue, setIssue] = useState({ title: '', description: '' });
  const funding = latestByType(ledgerEntries, 'homeowner_funding');
  const release = latestByType(ledgerEntries, 'contractor_release');
  const fee = latestByType(ledgerEntries, 'contractor_fee');
  const refund = latestByType(ledgerEntries, 'homeowner_refund');
  const netToContractor = release
    ? money(release.amount)
    : (feeSnapshot ? money(Number(milestone.amount || 0) * (1 - Number(pick(feeSnapshot, ['contractorFeeRate'], 0)))) : null);

  return (
    <li className="cc-record">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{text(pick(milestone, ['title', 'name'], 'Milestone'))}</p>
          <p className="mt-1 text-xs text-ink/70">
            Stage {text(pick(milestone, ['sequence'], '—'))}  {money(pick(milestone, ['amount'], null))} {' '}
            {asList(milestone.proofs).length} proof file(s)
          </p>
        </div>
        <Badge status={status}>{milestoneStatusLabel(status)}</Badge>
      </div>

      <div className="mt-3 space-y-1 text-xs text-ink/70">
        <p><span className="font-semibold text-ink">What to pay / when:</span> {status === 'awaiting_payment' ? `${PAYMENT_WORDING.paidToCraft}. ${PAYMENT_WORDING.whatToPayNow}` : status === 'funded' || funding ? PAYMENT_WORDING.noFurtherPayment : status === 'pending' ? PAYMENT_WORDING.legacyMilestone : PAYMENT_WORDING.noPaymentAction}</p>
        <p><span className="font-semibold text-ink">Proof:</span> {asList(milestone.proofs).length ? PAYMENT_WORDING.proofAvailable : PAYMENT_WORDING.noProof}</p>
        <p><span className="font-semibold text-ink">Release status:</span> {release ? `${PAYMENT_WORDING.releasedToContractor} (${money(release.amount)}).` : refund ? `${PAYMENT_WORDING.refundedToHomeowner} (${money(refund.amount)}).` : releaseHeld ? PAYMENT_WORDING.releaseHeld : status === 'approved' ? PAYMENT_WORDING.waitingRelease : status === 'released' ? PAYMENT_WORDING.releasedToContractor : status === 'refunded' ? PAYMENT_WORDING.refundedToHomeowner : PAYMENT_WORDING.notReleased}</p>
        {netToContractor ? <p><span className="font-semibold text-ink">{PAYMENT_WORDING.contractorNetAfterFee}:</span> {netToContractor}{fee ? ` (fee ${money(fee.amount)})` : ''}.</p> : null}
        {milestone?.approvalDueAt && status === 'completed_pending_approval' ? <p><span className="font-semibold text-ink">Approval window:</span> Admin review due {dateOf(milestone.approvalDueAt, true)} if no action is taken.</p> : null}
      </div>

      {milestone?.notes ? <p className="mt-2 text-xs text-ink/70">Progress note: {text(milestone.notes)}</p> : null}
      {milestone?.proofNotes ? <p className="mt-1 text-xs text-ink/70">Proof note: {text(milestone.proofNotes)}</p> : null}
      {asList(milestone.proofs).length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {asList(milestone.proofs).map((proof, index) => (
            <li key={proof?.id || index}>
              <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => onAction(() => openProof(milestone.id, proof.id), '')} type="button">
                Review proof  {dateOf(pick(proof, ['createdAt'], null), true)} {proof?.caption ? ` ${text(proof.caption)}` : ''}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {['submitted', 'completed_pending_approval'].includes(status) ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="cc-btn-primary text-xs" disabled={busy} onClick={() => onAction(() => apiJson(`/homeowner/milestones/${milestone.id}/approve`, 'POST', { reason: 'Homeowner approved the completed stage' }), 'Milestone approved. Release is recorded by admin after the fee is applied.')} type="button">Approve milestone</button>
          <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => setIssueOpen((v) => !v)} type="button">Raise issue</button>
        </div>
      ) : null}

      {issueOpen ? (
        <form className="mt-3 space-y-3 rounded-sm border border-outline-variant bg-surface-container-lowest p-4" onSubmit={(event) => {
          event.preventDefault();
          onAction(() => apiJson(`/homeowner/projects/${project.id}/issues`, 'POST', { title: issue.title, description: issue.description, milestoneId: milestone.id }), 'Issue recorded. The milestone is frozen while it is reviewed.').then((ok) => { if (ok) { setIssue({ title: '', description: '' }); setIssueOpen(false); } });
        }}>
          <p className="text-sm font-semibold">Raise an issue for this milestone</p>
          <Field label="Issue title"><input className="cc-input" value={issue.title} onChange={(e) => setIssue({ ...issue, title: e.target.value })} required /></Field>
          <Field label="What is wrong?"><textarea className="cc-input" rows="3" value={issue.description} onChange={(e) => setIssue({ ...issue, description: e.target.value })} required /></Field>
          <p className="cc-note">Raising an issue freezes this milestone until an admin records a decision.</p>
          <div className="flex gap-2"><button className="cc-btn-primary text-xs" disabled={busy} type="submit">Submit issue</button><button className="cc-btn-ghost text-xs" type="button" onClick={() => setIssueOpen(false)}>Cancel</button></div>
        </form>
      ) : null}

      {status === 'approved' && !release ? <p className="cc-note mt-3">Approved. {PAYMENT_WORDING.noAutoRelease}</p> : null}
      {status === 'awaiting_payment' ? <p className="cc-note mt-3">{PAYMENT_WORDING.paidToCraftHelp}</p> : null}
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

  useEffect(() => {
    if (projectId) setSelected(projectId);
  }, [projectId]);

  const projectsResource = useResource(useCallback(() => api('/homeowner/projects'), []));
  const detailResource = useResource(
    useCallback(() => (selected ? api(`/homeowner/projects/${selected}/detail`) : Promise.resolve(null)), [selected])
  );
  const ledgerResource = useResource(
    useCallback(() => (selected ? api(`/homeowner/projects/${selected}/ledger`) : Promise.resolve({ entries: [] })), [selected])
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
  const ledgerEntries = asList(ledgerResource.data?.entries || ledgerResource.data);
  const remaining = milestones.filter((item) => !['paid', 'approved', 'released', 'refunded', 'partially_settled'].includes(statusOf(item)));

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (success) setNotice(success);
      await Promise.all([projectsResource.reload(), detailResource.reload(), ledgerResource.reload()]);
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

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <Panel title="My projects" description="Accepted projects from the existing homeowner project record." loading={projectsResource.loading} error={projectsResource.error} empty={projects.length === 0} emptyMessage="No accepted projects yet.">
        <div className="cc-toolbar">
          <Field label="Search"><input className="cc-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Reference or contractor" /></Field>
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
                <button className={`w-full rounded-sm border p-4 text-left ${selected === item?.id ? 'border-secondary bg-secondary-container/30' : 'border-outline-variant bg-surface-container-lowest'}`} onClick={() => choose(item.id)} type="button">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{text(pick(item, ['title', 'briefTitle'], reference(item)))}</span>
                    <Badge status={pick(item, ['status'], '')} />
                  </span>
                  <span className="mt-2 block text-xs text-ink/70">Ref {reference(item)}  {contractorName(item)}  agreed {money(pick(item, ['agreedAmount', 'amount'], null))}</span>
                  <span className="mt-1 block text-xs text-ink/70">Progress {text(pick(item, ['progress', 'progressPercent'], '—'))}  next milestone {text(pick(item, ['nextMilestone', 'nextMilestoneTitle'], pick(item?.nextMilestone, ['title'], '—')))}  payment {text(pick(item, ['paymentStatus'], '—'))}</span>
                  <span className="mt-1 block text-xs text-ink/70">Last activity {dateOf(pick(item, ['lastActivityAt', 'updatedAt'], null), true)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>

      {!selected ? <div className="cc-empty">Select a project to open its tracker and detail record.</div> : null}

      {selected ? (
        <Panel title={project ? `Project ${reference(project)}` : 'Project detail'} description="Timeline derived from recorded milestones, payments, issues and agreement state." loading={detailResource.loading} error={detailResource.error}>
          <Tracker detail={detail} />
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
                  {pick(agreement, ['status'], '') === 'accepted' ? <p className="cc-note">Accepted agreements are immutable here. Any change requires a new version accepted by both parties.</p> : null}
                  {pick(agreement, ['status'], '') === 'accepted' && agreement?.id ? (
                    <a className="cc-btn-ghost inline-flex text-xs" href={`/api/homeowner/agreements/${agreement.id}/pdf`}>
                      Download agreement PDF
                    </a>
                  ) : null}
                  <DetailsToggle label="View agreement snapshots" value={{ scope: agreement.scopeSnapshot, quote: agreement.quoteSnapshot, stages: agreement.stageSnapshot }} />
                </div>
              ) : <div className="cc-empty mt-3">No agreement is recorded for this project.</div>}
            </section>
            <section>
              <h3 className="font-display text-lg">Handover &amp; remaining stages</h3>
              <div className="mt-3 space-y-3 text-sm">
                <p>Handover status: {text(pick(project, ['handoverStatus', 'handoverState'], '—'))}</p>
                <p>Handover recorded: {dateOf(pick(project, ['handoverAt', 'completedAt'], null), true)}</p>
                <p>Remaining stages: {remaining.length ? remaining.map((item) => text(pick(item, ['title', 'name'], `Stage ${item.sequence || ''}`))).join(', ') : 'None recorded'}</p>
                <p>Payment model: {PAYMENT_WORDING.paidToCraft}. {PAYMENT_WORDING.noAutoRelease}</p>
              </div>
              <div className="mt-3"><ProposedFeesNotice homeownerFeeRate={pick(detail?.feeSnapshot || agreement, ['homeownerFeeRate'], undefined)} contractorFeeRate={pick(detail?.feeSnapshot || agreement, ['contractorFeeRate'], undefined)} /></div>
            </section>
          </div>

          <section className="mt-8">
            <h3 className="font-display text-lg">Milestones</h3>
            {milestones.length === 0 ? <div className="cc-empty mt-3">No milestones have been created yet.</div> : (
              <ul className="mt-3 space-y-3">
                {milestones.map((milestone, index) => (
                  <MilestoneCard key={milestone?.id || index} milestone={milestone} project={project} feeSnapshot={detail.feeSnapshot || agreement} ledgerEntries={ledgerEntries.filter((e) => e.milestoneId === milestone.id)} busy={busy} onAction={run} />
                ))}
              </ul>
            )}
          </section>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section>
              <h3 className="font-display text-lg">Payment records</h3>
              {ledgerEntries.length === 0 && payments.length === 0 ? <div className="cc-empty mt-3">No payment records yet.</div> : (
                <ul className="mt-3 space-y-3">
                  {ledgerEntries.map((entry) => (
                    <li className="cc-record" key={entry.id}>
                      <p className="font-semibold">{text(entry.type.replaceAll('_', ' '))}  {money(entry.amount)}</p>
                      <p className="mt-1 text-xs text-ink/70">Reference {text(entry.reference || '—')}  recorded {dateOf(entry.createdAt, true)}</p>
                      {entry.note ? <p className="mt-1 text-xs text-ink/70">{text(entry.note)}</p> : null}
                    </li>
                  ))}
                  {payments.map((payment, index) => (
                    <li className="cc-record" key={payment?.id || `legacy-${index}`}>
                      <p className="font-semibold">Legacy record  {money(pick(payment, ['amount'], null))}  UPI {text(pick(payment, ['upiRef', 'upiReference'], '—'))}</p>
                      <p className="mt-1 text-xs text-ink/70">Recorded {dateOf(pick(payment, ['createdAt'], null), true)}  {text(pick(payment, ['status'], ''))}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="font-display text-lg">Fee records</h3>
              {fees.length === 0 ? <div className="cc-empty mt-3">No fee records yet.</div> : (
                <ul className="mt-3 space-y-3">
                  {fees.map((feeEntry, index) => (
                    <li className="cc-record" key={feeEntry?.id || index}>
                      <p className="font-semibold">{text(pick(feeEntry, ['payerRole'], 'Fee'))}  {money(pick(feeEntry, ['amount'], null))}</p>
                      <p className="mt-1 text-xs text-ink/70">Status <Badge status={pick(feeEntry, ['status'], '')} />  {text(pick(feeEntry, ['feeType', 'kind'], 'Recorded fee'))}</p>
                      {feeEntry?.correctsId ? <p className="mt-1 text-xs text-brass">Corrects fee {shortId(feeEntry.correctsId)}</p> : null}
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
              <form className="mt-4 space-y-3 rounded-sm border border-outline-variant bg-surface-container-lowest p-4" onSubmit={(event) => {
                event.preventDefault();
                run(() => apiJson(`/homeowner/projects/${project.id}/issues`, 'POST', { ...issueForm, milestoneId: issueForm.milestoneId || undefined }), 'Issue recorded. The affected stage is frozen until reviewed.').then((ok) => { if (ok) setIssueForm({ title: '', description: '', milestoneId: '' }); });
              }}>
                <p className="text-sm font-semibold">Raise an issue</p>
                <Field label="Title"><input className="cc-input" value={issueForm.title} onChange={(event) => setIssueForm({ ...issueForm, title: event.target.value })} required /></Field>
                <Field label="Milestone (optional)">
                  <select className="cc-input" value={issueForm.milestoneId} onChange={(event) => setIssueForm({ ...issueForm, milestoneId: event.target.value })}>
                    <option value="">Project-level issue</option>
                    {milestones.map((milestone) => <option key={milestone.id} value={milestone.id}>{text(milestone.title)} (Stage {milestone.sequence})</option>)}
                  </select>
                </Field>
                <Field label="Description"><textarea className="cc-input" rows="3" value={issueForm.description} onChange={(event) => setIssueForm({ ...issueForm, description: event.target.value })} required /></Field>
                <button className="cc-btn-primary text-xs" disabled={busy} type="submit">Raise issue</button>
              </form>
            </section>
            <section>
              <h3 className="font-display text-lg">Status history</h3>
              {history.length === 0 ? <div className="cc-empty mt-3">No status history recorded.</div> : (
                <ul className="mt-3 space-y-2 text-xs text-ink/70">
                  {history.slice(0, 12).map((item, index) => (
                    <li key={item?.id || index} className="border-b border-outline-variant pb-2">{dateOf(item.createdAt, true)}  {text(item.fromStatus || 'start')} {'->'} {text(item.toStatus)} {item.note ? ` ${text(item.note)}` : ''}</li>
                  ))}
                </ul>
              )}
              <h3 className="mt-6 font-display text-lg">Messages &amp; reviews</h3>
              <p className="mt-2 text-xs text-ink/70">Message threads: {threads.length}. Reviews: {reviews.length}.</p>
              <DetailsToggle label="View threads and reviews" value={{ threads, reviews }} />
            </section>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}