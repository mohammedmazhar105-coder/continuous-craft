import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../api.js';
import { PAYMENT_WORDING, milestoneStatusLabel } from '../shared/paymentWording.js';

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'â€”';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(number);
}

function percent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 'â€”';
  const pct = number <= 1 ? number * 100 : number;
  const rounded = Math.round(pct * 100) / 100;
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${label}%`;
}

function dateOf(value) {
  if (!value) return 'â€”';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'â€”' : date.toLocaleString();
}

function Notice({ error, notice }) {
  return (
    <>
      {error ? <p className="mt-4 rounded-sm bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p className="mt-4 rounded-sm bg-forest/10 px-4 py-3 text-sm text-forest">{notice}</p> : null}
    </>
  );
}

function EmptyState({ children }) {
  return (
    <div className="rounded-sm border border-dashed border-line bg-white/60 px-4 py-10 text-center text-sm text-ink/70">
      {children}
    </div>
  );
}

function StatusBadge({ status }) {
  const palette = {
    planning: 'bg-ink/5 text-ink/70',
    active: 'bg-forest/10 text-forest',
    paused: 'bg-brass/15 text-brass',
    completed: 'bg-forest/15 text-forest',
    cancelled: 'bg-red-50 text-red-700',
    pending: 'bg-ink/5 text-ink/70',
    in_progress: 'bg-brass/15 text-brass',
    submitted: 'bg-blue-50 text-blue-700',
    approved: 'bg-forest/10 text-forest',
    paid: 'bg-forest/15 text-forest',
    open: 'bg-red-50 text-red-700',
    resolved: 'bg-forest/10 text-forest',
    closed: 'bg-ink/5 text-ink/70',
    recorded: 'bg-forest/10 text-forest',
    corrected: 'bg-brass/15 text-brass',
  };
  const label = milestoneStatusLabel(status);
  return (
    <span className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wide ${palette[status] || 'bg-ink/5 text-ink/70'}`}>
      {label || String(status || '').replaceAll('_', ' ')}
    </span>
  );
}

function FeeDisclosure({ snapshot }) {
  if (!snapshot) return null;
  const homeownerZero = Number(snapshot.homeownerFeeRate) === 0;
  return (
    <div className="mt-4 rounded-sm border border-brass/30 bg-brass/5 p-4 text-sm">
      <p className="font-semibold text-ink">Fee disclosure (from accepted agreement)</p>
      <p className="mt-1 text-ink/70">
        {homeownerZero
          ? `No platform fee applies to the homeowner. Proposed contractor fee ${percent(snapshot.contractorFeeRate)}.`
          : `Proposed homeowner fee ${percent(snapshot.homeownerFeeRate)} Â· proposed contractor fee ${percent(snapshot.contractorFeeRate)}.`}{' '}
        {PAYMENT_WORDING.noAutoRelease}
      </p>
      <p className="mt-2 text-xs text-ink/70">{snapshot.paymentTerms || snapshot.feeTerms || ''}</p>
    </div>
  );
}

function ProjectTitle({ project }) {
  return (
    <div>
      <p className="font-display text-xl">Project {project.id.slice(0, 8)}</p>
      <p className="mt-1 text-xs text-ink/70">
        {dateOf(project.createdAt)} Â· contractor {project.contractorId.slice(0, 8)}
      </p>
    </div>
  );
}

function MilestoneListWith({ milestones, render }) {
  if (!milestones?.length) return <EmptyState>No milestones have been created yet.</EmptyState>;
  return (
    <div className="mt-4 space-y-3">
      {milestones.map((milestone) => (
        <div key={milestone.id} className="rounded-sm border border-line bg-white/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                {milestone.sequence}. {milestone.title}
              </p>
              <p className="mt-1 text-xs text-ink/70">
                {money(milestone.amount)} Â· {milestone.proofs?.length || 0} proof file(s)
              </p>
            </div>
            <StatusBadge status={milestone.status} />
          </div>
          {render ? render(milestone) : null}
        </div>
      ))}
    </div>
  );
}

async function openProof(path) {
  const response = await fetch(path, { credentials: 'include' });
  if (!response.ok) throw new Error('This proof is not available to your account');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function HomeownerProjects() {
  const [projects, setProjects] = useState([]);
  const [issues, setIssues] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [payment, setPayment] = useState(null);
  const [issue, setIssue] = useState({ projectId: '', milestoneId: '', title: '', description: '' });

  const load = useCallback(async () => {
    try {
      const [projectData, issueData] = await Promise.all([
        api('/homeowner/projects'),
        api('/homeowner/issues'),
      ]);
      setProjects(projectData.projects || []);
      setIssues(issueData.issues || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action, message) {
    try {
      await action();
      setError('');
      setNotice(message);
      await load();
    } catch (err) {
      setError(err.message);
      setNotice('');
    }
  }

  function startPayment(milestone) {
    setPayment({ milestoneId: milestone.id, amount: String(milestone.amount), upiRef: '', feeAcknowledged: false });
  }

  return (
    <section className="mt-8 space-y-8">
      <Notice error={error} notice={notice} />
      {projects.length === 0 ? <EmptyState>No accepted projects yet. Projects appear after both parties accept an agreement.</EmptyState> : null}
      {projects.map((project) => (
        <article key={project.id} className="cc-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
            <ProjectTitle project={project} />
            <StatusBadge status={project.status} />
          </div>
          <FeeDisclosure snapshot={project.feeSnapshot} />
          <MilestoneListWith
            milestones={project.milestones}
            render={(milestone) => (
              <div className="mt-3 space-y-3">
                {milestone.proofs?.length ? (
                  <div className="flex flex-wrap gap-2">
                    {milestone.proofs.map((proof) => (
                      <button
                        key={proof.id}
                        className="cc-btn-ghost text-xs"
                        onClick={() =>
                          run(
                            () => openProof(`/api/homeowner/milestones/${milestone.id}/proof/${proof.id}`),
                            ''
                          )
                        }
                        type="button"
                      >
                        View proof Â· {dateOf(proof.createdAt)}
                      </button>
                    ))}
                  </div>
                ) : null}
                {milestone.status === 'submitted' ? (
                  <button
                    className="cc-btn-primary text-xs"
                    onClick={() =>
                      run(
                        () => apiJson(`/homeowner/milestones/${milestone.id}/approve`, 'POST', { reason: 'Homeowner accepted the completed stage' }),
                        'Milestone approved. You can now record the direct UPI payment.'
                      )
                    }
                    type="button"
                  >
                    Approve milestone
                  </button>
                ) : null}
                {milestone.status === 'approved' ? (
                  payment?.milestoneId === milestone.id ? (
                    <form
                      className="space-y-3 rounded-sm border border-line bg-white p-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        run(
                          () =>
                            apiJson(`/homeowner/milestones/${milestone.id}/payment`, 'POST', {
                              amount: Number(payment.amount),
                              upiRef: payment.upiRef,
                              feeAcknowledged: payment.feeAcknowledged,
                            }),
                          'Direct UPI reference recorded. Fees were calculated from the accepted agreement snapshot.'
                        );
                      }}
                    >
                      <p className="text-sm font-semibold">Record direct UPI payment</p>
                      <label className="block text-xs text-ink/70">
                        Amount
                        <input
                          className="cc-input mt-1 w-full"
                          type="number"
                          min="0"
                          step="0.01"
                          value={payment.amount}
                          onChange={(event) => setPayment({ ...payment, amount: event.target.value })}
                        />
                      </label>
                      <label className="block text-xs text-ink/70">
                        UPI reference
                        <input
                          className="cc-input mt-1 w-full"
                          value={payment.upiRef}
                          onChange={(event) => setPayment({ ...payment, upiRef: event.target.value })}
                        />
                      </label>
                      <label className="flex items-start gap-2 text-xs text-ink/70">
                        <input
                          type="checkbox"
                          checked={payment.feeAcknowledged}
                          onChange={(event) => setPayment({ ...payment, feeAcknowledged: event.target.checked })}
                        />
                        <span>
                          {Number(project.feeSnapshot?.homeownerFeeRate) === 0 ? (
                            <>No platform fee applies to the homeowner. I confirm the disclosed contractor proposed fee ({percent(project.feeSnapshot?.contractorFeeRate)}). Proposed fee, nothing is collected automatically. This action records a reference only; it does not transfer money.</>
                          ) : (
                            <>I confirm the disclosed homeowner ({percent(project.feeSnapshot?.homeownerFeeRate)}) and contractor ({percent(project.feeSnapshot?.contractorFeeRate)}) proposed fees. Proposed fee, nothing is collected automatically. This action records a reference only; it does not transfer money.</>
                          )}
                        </span>
                      </label>
                      <div className="flex gap-2">
                        <button className="cc-btn-primary text-xs" type="submit">Record payment</button>
                        <button className="cc-btn-ghost text-xs" onClick={() => setPayment(null)} type="button">Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <button className="cc-btn-primary text-xs" onClick={() => startPayment(milestone)} type="button">
                      Record UPI payment
                    </button>
                  )
                ) : null}
              </div>
            )}
          />
          <form
            className="mt-5 grid gap-3 border-t border-line pt-5 sm:grid-cols-[1fr_2fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              run(
                () =>
                  apiJson(`/homeowner/projects/${project.id}/issues`, 'POST', {
                    title: issue.projectId === project.id ? issue.title : 'Project issue',
                    description: issue.projectId === project.id ? issue.description : 'Describe the issue',
                    milestoneId: issue.projectId === project.id ? issue.milestoneId || undefined : undefined,
                  }),
                'Issue recorded for admin review.'
              );
            }}
          >
            <input
              className="cc-input w-full"
              aria-label="Issue title"
              placeholder="Issue title"
              value={issue.projectId === project.id ? issue.title : ''}
              onChange={(event) => setIssue({ ...issue, projectId: project.id, title: event.target.value })}
            />
            <input
              className="cc-input w-full"
              aria-label="Issue description"
              placeholder="Describe the issue"
              value={issue.projectId === project.id ? issue.description : ''}
              onChange={(event) => setIssue({ ...issue, projectId: project.id, description: event.target.value })}
            />
            <button className="cc-btn-ghost text-xs" type="submit">Raise issue</button>
          </form>
        </article>
      ))}

      <section className="cc-card p-6">
        <h2 className="font-display text-xl">Project issues</h2>
        <div className="mt-4 space-y-3">
          {issues.length === 0 ? <EmptyState>No project issues recorded.</EmptyState> : null}
          {issues.map((item) => (
            <div key={item.id} className="rounded-sm border border-line p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{item.title}</p>
                <StatusBadge status={item.status} />
              </div>
              <p className="mt-2 text-ink/70">{item.description}</p>
              {item.resolution ? <p className="mt-2 text-xs text-forest">Resolution: {item.resolution}</p> : null}
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}

export function ContractorProjects() {
  const [projects, setProjects] = useState([]);
  const [issues, setIssues] = useState([]);
  const [ledgers, setLedgers] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [proofForms, setProofForms] = useState({});
  const [issue, setIssue] = useState({ projectId: '', title: '', description: '' });

  const load = useCallback(async () => {
    try {
      const [projectData, issueData] = await Promise.all([api('/contractor/projects'), api('/contractor/issues')]);
      const nextProjects = projectData.projects || [];
      setProjects(nextProjects);
      setIssues(issueData.issues || []);
      const entries = await Promise.all(nextProjects.map(async (p) => {
        try { const d = await api(`/contractor/projects/${p.id}/ledger`); return [p.id, d.entries || []]; }
        catch { return [p.id, []]; }
      }));
      setLedgers(Object.fromEntries(entries));
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action, message) {
    try {
      await action();
      setError('');
      setNotice(message);
      await load();
    } catch (err) {
      setError(err.message);
      setNotice('');
    }
  }

  return (
    <section className="mt-8 space-y-8">
      <Notice error={error} notice={notice} />
      {projects.length === 0 ? <EmptyState>No accepted projects yet.</EmptyState> : null}
      {projects.map((project) => (
        <article key={project.id} className="cc-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
            <ProjectTitle project={project} />
            <StatusBadge status={project.status} />
          </div>
          <FeeDisclosure snapshot={project.feeSnapshot} />
          <MilestoneListWith
            milestones={project.milestones}
            render={(milestone) => {
              const form = proofForms[milestone.id] || { caption: '', file: null };
              const entries = (ledgers[project.id] || []).filter((e) => e.milestoneId === milestone.id);
              const release = entries.find((e) => e.type === 'contractor_release');
              const fee = entries.find((e) => e.type === 'contractor_fee');
              const funded = entries.find((e) => e.type === 'homeowner_funding');
              const net = release ? money(release.amount) : (project.feeSnapshot ? money(Number(milestone.amount || 0) * (1 - Number(project.feeSnapshot.contractorFeeRate || 0))) : null);
              const canStart = milestone.status === 'pending' || milestone.status === 'funded';
              return (
                <div className="mt-3 space-y-3">
                  <div className="space-y-1 text-xs text-ink/70">
                    <p><span className="font-semibold text-ink">Payment status:</span> {funded ? PAYMENT_WORDING.paidToCraft : (milestone.status === 'pending' ? 'Legacy milestone (before company-collected funding)' : PAYMENT_WORDING.awaitingFundingStatus + '.')}</p>
                    <p><span className="font-semibold text-ink">Release status:</span> {release ? `${PAYMENT_WORDING.releasedToContractor} (${money(release.amount)})` : milestone.status === 'approved' ? 'Approved. Waiting for admin release.' : 'Not released yet.'}</p>
                    {net ? <p><span className="font-semibold text-ink">Net amount after fee:</span> {net}{fee ? ` (fee ${money(fee.amount)})` : project.feeSnapshot ? ` (fee ${percent(project.feeSnapshot.contractorFeeRate)} of milestone amount)` : ''}.</p> : null}
                  </div>
                  {milestone.proofs?.length ? (
                    <div className="flex flex-wrap gap-2">
                      {milestone.proofs.map((proof) => (
                        <button key={proof.id} className="cc-btn-ghost text-xs" onClick={() => run(() => openProof(`/api/contractor/milestones/${milestone.id}/proof/${proof.id}`), '')} type="button">
                          View proof {dateOf(proof.createdAt)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {['pending', 'awaiting_payment', 'funded'].includes(milestone.status) ? (
                    <button className="cc-btn-primary text-xs" disabled={!canStart} onClick={() => run(() => apiJson(`/contractor/milestones/${milestone.id}/start`, 'POST', { reason: 'Work started' }), 'Milestone marked in progress.')} type="button">
                      {milestone.status === 'awaiting_payment' ? 'Waiting for payment to Continuous Craft' : 'Start milestone'}
                    </button>
                  ) : null}
                  {['in_progress', 'submitted', 'completed_pending_approval'].includes(milestone.status) ? (
                    <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => {
                      event.preventDefault();
                      if (!form.file) { setError('Choose a proof image first.'); return; }
                      const data = new FormData();
                      data.append('photo', form.file);
                      data.append('caption', form.caption);
                      run(() => api(`/contractor/milestones/${milestone.id}/proof`, { method: 'POST', body: data }), 'Private stage proof uploaded.');
                    }}>
                      <input aria-label={`Proof caption for ${milestone.title || 'stage'}`} className="cc-input w-full text-xs" placeholder="Proof caption" value={form.caption} onChange={(event) => setProofForms({ ...proofForms, [milestone.id]: { ...form, caption: event.target.value } })} />
                      <input aria-label={`Proof image for ${milestone.title || 'stage'}`} className="w-full text-xs" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setProofForms({ ...proofForms, [milestone.id]: { ...form, file: event.target.files?.[0] || null } })} />
                      <button className="cc-btn-ghost text-xs" type="submit">Upload proof</button>
                    </form>
                  ) : null}
                  {milestone.status === 'in_progress' ? (
                    <button className="cc-btn-primary text-xs" onClick={() => run(() => apiJson(`/contractor/milestones/${milestone.id}/submit`, 'POST', { reason: 'Proof submitted' }), 'Milestone submitted for homeowner approval.')} type="button">
                      Submit for approval
                    </button>
                  ) : null}
                </div>
              );
            }}
          />
          <form
            className="mt-5 grid gap-3 border-t border-line pt-5 sm:grid-cols-[1fr_2fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              run(
                () =>
                  apiJson(`/contractor/projects/${project.id}/issues`, 'POST', {
                    title: issue.projectId === project.id ? issue.title : 'Project issue',
                    description: issue.projectId === project.id ? issue.description : 'Describe the issue',
                  }),
                'Issue recorded for admin review.'
              );
            }}
          >
            <input
              className="cc-input w-full"
              aria-label="Issue title"
              placeholder="Issue title"
              value={issue.projectId === project.id ? issue.title : ''}
              onChange={(event) => setIssue({ ...issue, projectId: project.id, title: event.target.value })}
            />
            <input
              className="cc-input w-full"
              aria-label="Issue description"
              placeholder="Describe the issue"
              value={issue.projectId === project.id ? issue.description : ''}
              onChange={(event) => setIssue({ ...issue, projectId: project.id, description: event.target.value })}
            />
            <button className="cc-btn-ghost text-xs" type="submit">Raise issue</button>
          </form>
        </article>
      ))}

      <section className="cc-card p-6">
        <h2 className="font-display text-xl">Project issues</h2>
        <div className="mt-4 space-y-3">
          {issues.length === 0 ? <EmptyState>No project issues recorded.</EmptyState> : null}
          {issues.map((item) => (
            <div key={item.id} className="rounded-sm border border-line p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{item.title}</p>
                <StatusBadge status={item.status} />
              </div>
              <p className="mt-2 text-ink/70">{item.description}</p>
              {item.resolution ? <p className="mt-2 text-xs text-forest">Resolution: {item.resolution}</p> : null}
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}

export function AdminProjects() {
  const [projects, setProjects] = useState([]);
  const [issues, setIssues] = useState([]);
  const [fees, setFees] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resolutions, setResolutions] = useState({});
  const [corrections, setCorrections] = useState({});
  const [statuses, setStatuses] = useState({});

  const load = useCallback(async () => {
    try {
      const [projectData, issueData, feeData] = await Promise.all([
        api('/admin/projects'),
        api('/admin/issues'),
        api('/admin/fees'),
      ]);
      setProjects(projectData.projects || []);
      setIssues(issueData.issues || []);
      setFees(feeData.fees || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action, message) {
    try {
      await action();
      setError('');
      setNotice(message);
      await load();
    } catch (err) {
      setError(err.message);
      setNotice('');
    }
  }

  return (
    <section className="mt-8 space-y-8">
      <Notice error={error} notice={notice} />

      <section className="cc-card p-6">
        <h2 className="font-display text-xl">Projects</h2>
        <div className="mt-4 space-y-4">
          {projects.length === 0 ? <EmptyState>No projects yet.</EmptyState> : null}
          {projects.map((project) => (
            <div key={project.id} className="rounded-sm border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ProjectTitle project={project} />
                <StatusBadge status={project.status} />
              </div>
              <form
                className="mt-3 flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(
                    () =>
                      apiJson(`/admin/projects/${project.id}/status`, 'POST', {
                        status: statuses[project.id] || 'active',
                        reason: 'Administrator status update',
                      }),
                    'Project status updated.'
                  );
                }}
              >
                <select
                  aria-label={`Status for project ${project.title || project.id}`}
                  className="cc-input"
                  value={statuses[project.id] || 'active'}
                  onChange={(event) => setStatuses({ ...statuses, [project.id]: event.target.value })}
                >
                  {['planning', 'active', 'paused', 'completed', 'cancelled'].map((status) => (
                    <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>
                  ))}
                </select>
                <button className="cc-btn-ghost text-xs" type="submit">Update status</button>
              </form>
            </div>
          ))}
        </div>
      </section>

      <section className="cc-card p-6">
        <h2 className="font-display text-xl">Issue queue</h2>
        <div className="mt-4 space-y-4">
          {issues.length === 0 ? <EmptyState>No issues reported.</EmptyState> : null}
          {issues.map((item) => {
            const form = resolutions[item.id] || { status: 'in_progress', resolution: '' };
            return (
              <div key={item.id} className="rounded-sm border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{item.title}</p>
                  <StatusBadge status={item.status} />
                </div>
                <p className="mt-2 text-sm text-ink/70">{item.description}</p>
                <form
                  className="mt-3 grid gap-2 sm:grid-cols-[150px_1fr_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    run(
                      () => apiJson(`/admin/issues/${item.id}/resolve`, 'POST', form),
                      'Issue resolution recorded.'
                    );
                  }}
                >
                  <select
                    aria-label={`Resolution status for ${item.title}`}
                    className="cc-input"
                    value={form.status}
                    onChange={(event) => setResolutions({ ...resolutions, [item.id]: { ...form, status: event.target.value } })}
                  >
                    <option value="in_progress">in progress</option>
                    <option value="resolved">resolved</option>
                    <option value="closed">closed</option>
                  </select>
                  <input
                    aria-label={`Resolution notes for ${item.title}`}
                    className="cc-input w-full"
                    placeholder="Resolution notes"
                    value={form.resolution}
                    onChange={(event) => setResolutions({ ...resolutions, [item.id]: { ...form, resolution: event.target.value } })}
                  />
                  <button className="cc-btn-ghost text-xs" type="submit">Record</button>
                </form>
              </div>
            );
          })}
        </div>
      </section>

      <section className="cc-card p-6">
        <h2 className="font-display text-xl">Fee ledger</h2>
        <p className="mt-1 text-xs text-ink/70">Append-only. Corrections add a new row and never alter the original.</p>
        <div className="mt-4 space-y-4">
          {fees.length === 0 ? <EmptyState>No fees recorded yet.</EmptyState> : null}
          {fees.map((fee) => {
            const form = corrections[fee.id] || { amount: String(fee.amount), reason: '' };
            return (
              <div key={fee.id} className="rounded-sm border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-semibold">{fee.payerRole} fee Â· {money(fee.amount)}</p>
                    <p className="mt-1 text-xs text-ink/70">
                      Rate {percent(fee.rate)} Â· created {dateOf(fee.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={fee.status} />
                </div>
                {fee.correctsId ? <p className="mt-2 text-xs text-brass">Corrects fee {fee.correctsId.slice(0, 8)}</p> : null}
                <form
                  className="mt-3 grid gap-2 sm:grid-cols-[140px_1fr_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    run(
                      () =>
                        apiJson(`/admin/fees/${fee.id}/correct`, 'POST', {
                          amount: Number(form.amount),
                          reason: form.reason,
                        }),
                      'Fee correction appended.'
                    );
                  }}
                >
                  <input
                    aria-label="Corrected fee amount"
                    className="cc-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.amount}
                    onChange={(event) => setCorrections({ ...corrections, [fee.id]: { ...form, amount: event.target.value } })}
                  />
                  <input
                    aria-label="Correction reason"
                    className="cc-input w-full"
                    placeholder="Correction reason"
                    value={form.reason}
                    onChange={(event) => setCorrections({ ...corrections, [fee.id]: { ...form, reason: event.target.value } })}
                  />
                  <button className="cc-btn-ghost text-xs" type="submit">Correct</button>
                </form>
              </div>
            );
          })}
        </div>
      </section>
    </section>
  );
}
