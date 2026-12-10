import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, apiJson } from '../api.js';
import { AgreementWhatsApp } from '../shared/WhatsAppButton.jsx';

const emptyLine = { description: '', quantity: 1, unit: '', amount: 0 };
const emptyStage = { name: '', sequence: 1, amount: 0, description: '' };

function emptyQuote(scopeVersionId) {
  return {
    scopeVersionId: scopeVersionId || '',
    packageId: '',
    packageLevel: '',
    scope: '',
    lineItems: [{ ...emptyLine }],
    materialBrand: '',
    materialSpecification: '',
    plywoodGrade: '',
    laminateSpecification: '',
    hardwareSpecification: '',
    warranty: '',
    labourCost: 0,
    materialCost: 0,
    estimatedDuration: '',
    proposedStages: [{ ...emptyStage }],
    exclusions: '',
    notes: '',
    validUntil: '',
  };
}

function asList(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function dateOf(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function inputDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(number);
}

function split(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="cc-label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-ink/70">{hint}</span> : null}
    </label>
  );
}

function Notice({ error, notice }) {
  return (
    <>
      {error ? <p className="mt-6 rounded-sm bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p className="mt-6 rounded-sm bg-forest/10 px-4 py-3 text-sm text-forest">{notice}</p> : null}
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
    draft: 'bg-limestone text-ink/70', pending: 'bg-brass/15 text-brass', approved: 'bg-forest/15 text-forest',
    rejected: 'bg-red-100 text-red-800', paused: 'bg-ink/10 text-ink/70', invited: 'bg-brass/15 text-brass',
    quoted: 'bg-forest/15 text-forest', expired: 'bg-ink/10 text-ink/70', undecided: 'bg-limestone text-ink/70',
    selected: 'bg-forest/15 text-forest', open: 'bg-brass/15 text-brass', answered: 'bg-forest/15 text-forest',
    awaiting_homeowner: 'bg-brass/15 text-brass', awaiting_contractor: 'bg-brass/15 text-brass',
    accepted: 'bg-forest/15 text-forest', cancelled: 'bg-red-100 text-red-800', ready: 'bg-forest/15 text-forest',
  };
  return (
    <span className={`rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${palette[status] || 'bg-limestone text-ink/70'}`}>
      {String(status || '—').replaceAll('_', ' ')}
    </span>
  );
}

function Tabs({ tabs, tab, setTab }) {
  return (
    <nav className="mt-6 flex flex-wrap gap-2">
      {tabs.map((item) => (
        <button className={`cc-btn ${tab === item.key ? 'bg-forest text-white' : 'border border-line bg-white text-ink'}`} key={item.key} onClick={() => setTab(item.key)} type="button">
          {item.label}
        </button>
      ))}
    </nav>
  );
}

function QuoteForm({ value, onChange, onSubmit, busy, editing, packages }) {
  const total = Number(value.labourCost || 0) + Number(value.materialCost || 0);
  const stageTotal = asList(value.proposedStages).reduce((sum, stage) => sum + Number(stage.amount || 0), 0);
  const stagesMatch = Math.abs(stageTotal - total) < 0.01;
  const canSave = Boolean(
    value.scope.trim() &&
    value.validUntil &&
    value.proposedStages.length &&
    value.proposedStages.every((stage) => stage.name.trim())
  );

  function updateRow(key, index, field, fieldValue) {
    const rows = [...value[key]];
    rows[index] = { ...rows[index], [field]: fieldValue };
    onChange({ ...value, [key]: rows });
  }

  function submit(saveAsDraft) {
    onSubmit({ ...value, saveAsDraft });
  }

  return (
    <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); submit(false); }}>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Approved package" hint="Optional. Only your submitted packages are listed.">
          <select className="cc-input" value={value.packageId} onChange={(e) => onChange({ ...value, packageId: e.target.value })}>
            <option value="">No published package selected</option>
            {packages.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.name} · {pkg.level}</option>)}
          </select>
        </Field>
        <Field label="Package level">
          <select className="cc-input" value={value.packageLevel} onChange={(e) => onChange({ ...value, packageLevel: e.target.value })}>
            <option value="">Select level</option>
            <option value="basic">Basic</option>
            <option value="standard">Standard</option>
            <option value="premium">Premium</option>
          </select>
        </Field>
      </div>
      <Field label="Item-wise work description"><textarea className="cc-input" rows="3" value={value.scope} onChange={(e) => onChange({ ...value, scope: e.target.value })} required /></Field>

      <div>
        <div className="flex items-center justify-between">
          <p className="cc-label">Line items</p>
          <button className="text-xs font-semibold text-forest" onClick={() => onChange({ ...value, lineItems: [...value.lineItems, { ...emptyLine }] })} type="button">Add item</button>
        </div>
        <div className="space-y-3">
          {value.lineItems.map((row, index) => (
            <div className="grid gap-3 sm:grid-cols-4" key={`line-${index}`}>
              <input className="cc-input sm:col-span-2" placeholder="Work item" value={row.description} onChange={(e) => updateRow('lineItems', index, 'description', e.target.value)} required />
              <input className="cc-input" type="number" min="0" step="0.01" placeholder="Qty" value={row.quantity} onChange={(e) => updateRow('lineItems', index, 'quantity', Number(e.target.value))} />
              <input className="cc-input" type="number" min="0" step="0.01" placeholder="Amount" value={row.amount} onChange={(e) => updateRow('lineItems', index, 'amount', Number(e.target.value))} />
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Material brand"><input className="cc-input" value={value.materialBrand} onChange={(e) => onChange({ ...value, materialBrand: e.target.value })} /></Field>
        <Field label="Material specification"><input className="cc-input" value={value.materialSpecification} onChange={(e) => onChange({ ...value, materialSpecification: e.target.value })} /></Field>
        <Field label="Plywood grade"><input className="cc-input" value={value.plywoodGrade} onChange={(e) => onChange({ ...value, plywoodGrade: e.target.value })} /></Field>
        <Field label="Laminate specification"><input className="cc-input" value={value.laminateSpecification} onChange={(e) => onChange({ ...value, laminateSpecification: e.target.value })} /></Field>
        <Field label="Hardware specification"><input className="cc-input" value={value.hardwareSpecification} onChange={(e) => onChange({ ...value, hardwareSpecification: e.target.value })} /></Field>
        <Field label="Warranty terms"><input className="cc-input" value={value.warranty} onChange={(e) => onChange({ ...value, warranty: e.target.value })} /></Field>
        <Field label="Labour cost (INR)"><input className="cc-input" type="number" min="0" step="0.01" value={value.labourCost} onChange={(e) => onChange({ ...value, labourCost: Number(e.target.value) })} required /></Field>
        <Field label="Material cost (INR)"><input className="cc-input" type="number" min="0" step="0.01" value={value.materialCost} onChange={(e) => onChange({ ...value, materialCost: Number(e.target.value) })} required /></Field>
        <Field label="Total quotation amount"><input className="cc-input" readOnly value={total} /><span className="mt-1 block text-xs text-ink/70">Calculated as labour + material.</span></Field>
        <Field label="Estimated duration"><input className="cc-input" value={value.estimatedDuration} onChange={(e) => onChange({ ...value, estimatedDuration: e.target.value })} placeholder="8 weeks" /></Field>
        <Field label="Valid until"><input className="cc-input" type="date" value={value.validUntil} onChange={(e) => onChange({ ...value, validUntil: e.target.value })} required /></Field>
        <Field label="Exclusions" hint="Comma separated"><input className="cc-input" value={value.exclusions} onChange={(e) => onChange({ ...value, exclusions: e.target.value })} /></Field>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="cc-label">Proposed stages</p>
          <button className="text-xs font-semibold text-forest" onClick={() => onChange({ ...value, proposedStages: [...value.proposedStages, { ...emptyStage, sequence: value.proposedStages.length + 1 }] })} type="button">Add stage</button>
        </div>
        <div className="space-y-3">
          {value.proposedStages.map((row, index) => (
            <div className="grid gap-3 sm:grid-cols-4" key={`stage-${index}`}>
              <input className="cc-input sm:col-span-2" placeholder="Stage name" value={row.name} onChange={(e) => updateRow('proposedStages', index, 'name', e.target.value)} required />
              <input className="cc-input" type="number" min="1" placeholder="Sequence" value={row.sequence} onChange={(e) => updateRow('proposedStages', index, 'sequence', Number(e.target.value))} />
              <input className="cc-input" type="number" min="0" step="0.01" placeholder="Amount" value={row.amount} onChange={(e) => updateRow('proposedStages', index, 'amount', Number(e.target.value))} />
            </div>
          ))}
        </div>
        <p className={`mt-2 text-xs ${stagesMatch ? 'text-ink/70' : 'text-red-700'}`}>
          Stage amounts: {money(stageTotal)} of {money(total)}. {stagesMatch ? 'Amounts match.' : 'Stage amounts must add up to the total quotation amount.'}
        </p>
      </div>

      <Field label="Additional notes"><textarea className="cc-input" rows="3" value={value.notes} onChange={(e) => onChange({ ...value, notes: e.target.value })} /></Field>
      <div className="flex flex-wrap gap-3">
        <button className="cc-btn-primary" disabled={busy || !canSave || !stagesMatch} type="submit">{busy ? 'Saving…' : editing ? 'Resubmit quotation' : 'Submit quotation'}</button>
        <button className="cc-btn-ghost" disabled={busy || !canSave || !stagesMatch} onClick={() => submit(true)} type="button">Save as draft</button>
      </div>
    </form>
  );
}

function quoteToForm(quote, scopeVersionId) {
  return {
    scopeVersionId: quote.scopeVersionId || scopeVersionId || '',
    packageId: quote.packageId || '',
    packageLevel: quote.packageLevel || '',
    scope: quote.scope || '',
    lineItems: asList(quote.lineItems).length ? asList(quote.lineItems).map((item) => ({
      description: item.description || '', quantity: Number(item.quantity || 0), unit: item.unit || '', amount: Number(item.amount || 0),
    })) : [{ ...emptyLine }],
    materialBrand: quote.materialBrand || '',
    materialSpecification: quote.materialSpecification || '',
    plywoodGrade: quote.plywoodGrade || '',
    laminateSpecification: quote.laminateSpecification || '',
    hardwareSpecification: quote.hardwareSpecification || '',
    warranty: quote.warranty || '',
    labourCost: Number(quote.labourCost || 0),
    materialCost: Number(quote.materialCost || 0),
    estimatedDuration: quote.estimatedDuration || '',
    proposedStages: asList(quote.proposedStages).length ? asList(quote.proposedStages).map((stage) => ({
      name: stage.name || '', sequence: Number(stage.sequence || 1), amount: Number(stage.amount || 0), description: stage.description || '',
    })) : [{ ...emptyStage }],
    exclusions: asList(quote.exclusions).join(', '),
    notes: quote.notes || '',
    validUntil: inputDate(quote.validUntil),
  };
}

export default function ContractorWork() {
  const [section, setSection] = useState('requests');
  const [invitations, setInvitations] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [agreements, setAgreements] = useState([]);
  const [packages, setPackages] = useState([]);
  const [selectedInvitationId, setSelectedInvitationId] = useState('');
  const [quoteForm, setQuoteForm] = useState(emptyQuote());
  const [editingQuoteId, setEditingQuoteId] = useState('');
  const [quoteDetail, setQuoteDetail] = useState(null);
  const [responses, setResponses] = useState({});
  const [selectedAgreementId, setSelectedAgreementId] = useState('');
  const [agreementAction, setAgreementAction] = useState({ mode: '', reason: '', timeline: '', warranty: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedInvitation = useMemo(
    () => invitations.find((item) => item.id === selectedInvitationId) || invitations[0] || null,
    [invitations, selectedInvitationId]
  );
  const selectedAgreement = useMemo(
    () => agreements.find((item) => item.id === selectedAgreementId) || agreements[0] || null,
    [agreements, selectedAgreementId]
  );

  const load = useCallback(async () => {
    try {
      const [requestData, quoteData, agreementData, packageData] = await Promise.all([
        api('/contractor/invitations'),
        api('/contractor/quotes'),
        api('/contractor/agreements'),
        api('/contractor/packages'),
      ]);
      setInvitations(requestData.invitations || []);
      setQuotes(quoteData.quotes || []);
      setAgreements(agreementData.agreements || []);
      setPackages(packageData.packages || []);
    } catch (err) { setError(err.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (selectedInvitation && !selectedInvitationId) {
      setSelectedInvitationId(selectedInvitation.id);
      setQuoteForm(quoteToForm(selectedInvitation.quote || {}, selectedInvitation.scope?.id || ''));
      setEditingQuoteId(selectedInvitation.quote && ['draft', 'rejected'].includes(selectedInvitation.quote.approvalStatus) ? selectedInvitation.quote.id : '');
    }
  }, [selectedInvitation, selectedInvitationId]);

  async function run(task, successMessage) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
      if (successMessage) setNotice(successMessage);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  function chooseInvitation(invitation) {
    setSelectedInvitationId(invitation.id);
    setQuoteForm(quoteToForm(invitation.quote || {}, invitation.scope?.id || ''));
    setEditingQuoteId(invitation.quote && ['draft', 'rejected'].includes(invitation.quote.approvalStatus) ? invitation.quote.id : '');
    setQuoteDetail(null);
  }

  async function saveQuote(input) {
    await run(async () => {
      const invitation = selectedInvitation;
      if (!invitation) throw new Error('Select a quote request first.');
      const payload = {
        ...input,
        packageId: input.packageId || null,
        packageLevel: input.packageLevel || null,
        scopeVersionId: invitation.scope?.id || input.scopeVersionId,
        totalAmount: Number(input.labourCost || 0) + Number(input.materialCost || 0),
        lineItems: asList(input.lineItems).filter((item) => item.description.trim()),
        proposedStages: asList(input.proposedStages).filter((stage) => stage.name.trim()),
        validUntil: input.validUntil ? new Date(input.validUntil).toISOString() : null,
      };
      if (editingQuoteId) {
        await apiJson(`/contractor/quotes/${editingQuoteId}`, 'PUT', payload);
      } else {
        await apiJson(`/contractor/invitations/${invitation.id}/quote`, 'POST', payload);
      }
      await load();
      setSection('quotes');
      setQuoteDetail(null);
    }, input.saveAsDraft ? 'Draft saved.' : 'Quotation submitted for review.');
  }

  async function declineQuoteRequest() {
    const invitation = selectedInvitation;
    if (!invitation) return;
    if (!window.confirm('Decline this quote request? The homeowner will not receive a quotation from you.')) return;
    await run(async () => {
      await apiJson(`/contractor/invitations/${invitation.id}/decline`, 'POST', {});
      setQuoteDetail(null);
      await load();
    }, 'Quote request declined.');
  }

  async function loadQuoteDetail(quoteId) {
    await run(async () => {
      const data = await api(`/contractor/quotes/${quoteId}`);
      setQuoteDetail(data);
      setResponses({});
    });
  }

  async function respond(clarificationId) {
    await run(async () => {
      await apiJson(`/contractor/clarifications/${clarificationId}/respond`, 'POST', { response: responses[clarificationId] || '' });
      await loadQuoteDetail(quoteDetail.quote.id);
    }, 'Clarification answered.');
  }

  async function applyAgreementAction(override) {
    // Accept is fired directly from the button, so pass the action explicitly
    // instead of relying on the stale React state in the same render cycle.
    const action = override || agreementAction;
    await run(async () => {
      if (action.mode === 'cancel') {
        await apiJson(`/contractor/agreements/${action.id}/cancel`, 'POST', { action: 'cancel', reason: action.reason });
      } else if (action.mode === 'amend') {
        const payload = { reason: action.reason };
        if (action.timeline) payload.timeline = action.timeline;
        if (action.warranty) payload.warranty = action.warranty;
        await apiJson(`/contractor/agreements/${action.id}/amend`, 'POST', payload);
      } else {
        await apiJson(`/contractor/agreements/${action.id}/accept`, 'POST', {});
      }
      setAgreementAction({ mode: '', reason: '', timeline: '', warranty: '' });
      await load();
    }, action.mode === 'amend' ? 'New agreement version created.' : action.mode === 'cancel' ? 'Agreement cancelled.' : 'Agreement accepted.');
  }

  return (
    <section className="mt-8">
      <Tabs
        tab={section}
        setTab={setSection}
        tabs={[
          { key: 'requests', label: `Quote requests (${invitations.length})` },
          { key: 'quotes', label: `My quotes (${quotes.length})` },
          { key: 'agreements', label: `Agreements (${agreements.length})` },
        ]}
      />
      <Notice error={error} notice={notice} />

      {section === 'requests' ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
          <aside className="cc-card p-4">
            <h2 className="font-display text-xl">Assigned briefs</h2>
            {invitations.length === 0 ? <div className="mt-4"><EmptyState>No quote requests assigned</EmptyState></div> : (
              <ul className="mt-4 space-y-2">
                {invitations.map((item) => (
                  <li key={item.id}>
                    <button className={`w-full rounded-sm border px-3 py-3 text-left ${selectedInvitation?.id === item.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`} onClick={() => chooseInvitation(item)} type="button">
                      <span className="block text-sm font-semibold">{item.brief?.title || 'Project brief'}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70"><StatusBadge status={item.status} /> {item.quote ? 'quote saved' : 'not quoted'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="cc-card space-y-6 p-6">
            {selectedInvitation ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <h3 className="font-display text-2xl">{selectedInvitation.brief?.title || 'Project brief'}</h3>
                    <p className="mt-1 text-xs text-ink/70">Scope version {selectedInvitation.scope?.version || '—'} · {selectedInvitation.scope?.status || '—'}</p>
                  </div>
                  <StatusBadge status={selectedInvitation.scope?.status} />
                </div>
                <div className="grid gap-4 text-sm sm:grid-cols-2">
                  <p><strong>Location:</strong> {selectedInvitation.brief?.location || '—'}</p>
                  <p><strong>Area:</strong> {selectedInvitation.brief?.areaSqft || '—'} sq ft</p>
                  <p><strong>Project type:</strong> {selectedInvitation.brief?.projectType || '—'}</p>
                  <p><strong>Budget:</strong> {money(selectedInvitation.brief?.budgetMin)} – {money(selectedInvitation.brief?.budgetMax)}</p>
                  <p className="sm:col-span-2"><strong>Required work:</strong> {asList(selectedInvitation.brief?.requiredWork).join(', ') || '—'}</p>
                  <p className="sm:col-span-2"><strong>Description:</strong> {selectedInvitation.brief?.description || '—'}</p>
                </div>
                {selectedInvitation.scope ? (
                  <div className="rounded-sm border border-line bg-white p-4 text-sm">
                    <h4 className="font-display text-lg">Approved scope</h4>
                    <p className="mt-2"><strong>Included:</strong> {asList(selectedInvitation.scope.includedWork).join(', ') || '—'}</p>
                    <p className="mt-1"><strong>Excluded:</strong> {asList(selectedInvitation.scope.excludedWork).join(', ') || '—'}</p>
                    <p className="mt-1"><strong>Materials:</strong> {asList(selectedInvitation.scope.materialExpectations).join(', ') || '—'}</p>
                    <p className="mt-1"><strong>Measurements:</strong> {asList(selectedInvitation.scope.measurements).map((item) => `${item.room}: ${item.measurement}`).join('; ') || '—'}</p>
                  </div>
                ) : <EmptyState>No approved scope is attached to this request.</EmptyState>}
                {['declined', 'expired'].includes(selectedInvitation.status) ? (
                  <p className="rounded-sm border border-line bg-white p-4 text-sm text-ink/70">
                    This quote request is {selectedInvitation.status}. The administrator can replace it if needed.
                  </p>
                ) : (
                  <>
                    {selectedInvitation.status === 'invited' && !selectedInvitation.quote ? (
                      <div className="flex justify-end">
                        <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={declineQuoteRequest} type="button">Decline request</button>
                      </div>
                    ) : null}
                    <QuoteForm value={quoteForm} onChange={setQuoteForm} onSubmit={saveQuote} busy={busy} editing={Boolean(editingQuoteId)} packages={packages.filter((pkg) => pkg.approvalStatus === 'approved')} />
                  </>
                )}
              </>
            ) : <EmptyState>Select an assigned brief to write a quotation.</EmptyState>}
          </div>
        </div>
      ) : null}

      {section === 'quotes' ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="cc-card p-4">
            <h2 className="font-display text-xl">Submitted quotes</h2>
            {quotes.length === 0 ? <div className="mt-4"><EmptyState>No quotations yet</EmptyState></div> : (
              <ul className="mt-4 space-y-2">
                {quotes.map((quote) => (
                  <li key={quote.id}>
                    <button className={`w-full rounded-sm border px-3 py-3 text-left ${quoteDetail?.quote?.id === quote.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`} onClick={() => loadQuoteDetail(quote.id)} type="button">
                      <span className="block text-sm font-semibold">{money(quote.amount)}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70"><StatusBadge status={quote.approvalStatus} /> {dateOf(quote.submittedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="cc-card p-6">
            {quoteDetail ? (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <h3 className="font-display text-2xl">Quotation detail</h3>
                  <StatusBadge status={quoteDetail.quote.approvalStatus} />
                </div>
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-ink/70">Total</dt><dd>{money(quoteDetail.quote.amount)}</dd></div>
                  <div><dt className="text-ink/70">Valid until</dt><dd>{dateOf(quoteDetail.quote.validUntil)}</dd></div>
                  <div><dt className="text-ink/70">Labour</dt><dd>{money(quoteDetail.quote.labourCost)}</dd></div>
                  <div><dt className="text-ink/70">Materials</dt><dd>{money(quoteDetail.quote.materialCost)}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-ink/70">Materials</dt><dd>{quoteDetail.quote.materialSpecification || '—'}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-ink/70">Stages</dt><dd>{asList(quoteDetail.quote.proposedStages).map((stage) => `${stage.name} (${money(stage.amount)})`).join('; ') || '—'}</dd></div>
                </dl>
                <div>
                  <h4 className="font-display text-lg">Clarifications</h4>
                  {asList(quoteDetail.clarifications).length === 0 ? <div className="mt-3"><EmptyState>No clarification requests</EmptyState></div> : (
                    <ul className="mt-3 space-y-3">
                      {quoteDetail.clarifications.map((item) => (
                        <li className="rounded-sm border border-line bg-white p-4 text-sm" key={item.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2"><p>{item.message}</p><StatusBadge status={item.status} /></div>
                          {item.response ? <p className="mt-2 text-xs text-forest">Response: {item.response}</p> : (
                            <div className="mt-3 space-y-2">
                              <textarea className="cc-input text-xs" rows="2" placeholder="Write your answer" value={responses[item.id] || ''} onChange={(e) => setResponses({ ...responses, [item.id]: e.target.value })} />
                              <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy || !(responses[item.id] || '').trim()} onClick={() => respond(item.id)} type="button">Send answer</button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4 className="font-display text-lg">Submitted versions</h4>
                  <ul className="mt-3 space-y-2 text-xs text-ink/70">
                    {asList(quoteDetail.versions).map((version) => (
                      <li className="rounded-sm border border-line bg-white p-3" key={version.id}>
                        <p className="font-semibold">Version {version.version} · {money(version.snapshot?.amount)} · {dateOf(version.createdAt)}</p>
                        <p className="mt-1 text-ink/70">{version.note}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : <EmptyState>Select one of your quotations to view its details, versions and clarifications.</EmptyState>}
          </div>
        </div>
      ) : null}

      {section === 'agreements' ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
          <aside className="cc-card p-4">
            <h2 className="font-display text-xl">Agreements</h2>
            {agreements.length === 0 ? <div className="mt-4"><EmptyState>No agreements yet</EmptyState></div> : (
              <ul className="mt-4 space-y-2">
                {agreements.map((item) => (
                  <li key={item.id}>
                    <button className={`w-full rounded-sm border px-3 py-3 text-left ${selectedAgreement?.id === item.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`} onClick={() => { setSelectedAgreementId(item.id); setAgreementAction({ mode: '', reason: '', timeline: '', warranty: '' }); }} type="button">
                      <span className="block text-sm font-semibold">Version {item.version} · {money(item.agreedAmount)}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70"><StatusBadge status={item.status} /></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="cc-card space-y-5 p-6">
            {selectedAgreement ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <h3 className="font-display text-2xl">Agreement version {selectedAgreement.version}</h3>
                  <StatusBadge status={selectedAgreement.status} />
                </div>
                <div className="rounded-sm border border-brass/30 bg-brass/5 p-4 text-sm">
                  <p className="font-semibold">Fees are proposed business terms</p>
                  <p className="mt-1 text-xs text-ink/70">
                    {Number(selectedAgreement.homeownerFeeRate) === 0
                      ? `No platform fee applies to the homeowner. Proposed contractor fee ${Number(selectedAgreement.contractorFeeRate) * 100}%.`
                      : `Homeowner ${Number(selectedAgreement.homeownerFeeRate) * 100}% · Contractor ${Number(selectedAgreement.contractorFeeRate) * 100}%.`}
                    {' '}They are not silently collected.
                  </p>
                </div>
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-ink/70">Agreed amount</dt><dd>{money(selectedAgreement.agreedAmount)}</dd></div>
                  <div><dt className="text-ink/70">Timeline</dt><dd>{selectedAgreement.timeline || '—'}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-ink/70">Payment terms</dt><dd>{selectedAgreement.paymentTerms}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-ink/70">Warranty</dt><dd>{selectedAgreement.warranty || '—'}</dd></div>
                  <div><dt className="text-ink/70">Homeowner accepted</dt><dd>{dateOf(selectedAgreement.homeownerAcceptedAt)}</dd></div>
                  <div><dt className="text-ink/70">Contractor accepted</dt><dd>{dateOf(selectedAgreement.contractorAcceptedAt)}</dd></div>
                </dl>
                {selectedAgreement.homeownerDetails?.phone ? (
                  <AgreementWhatsApp
                    details={selectedAgreement.homeownerDetails}
                    role="homeowner"
                    version={selectedAgreement.version}
                  />
                ) : null}
                {selectedAgreement.status === 'accepted' && selectedAgreement.id ? (
                  <a className="cc-btn-ghost inline-flex text-xs" href={`/api/contractor/agreements/${selectedAgreement.id}/pdf`}>
                    Download agreement PDF
                  </a>
                ) : null}
                <details className="rounded-sm border border-line bg-white p-4 text-xs">
                  <summary className="cursor-pointer font-semibold">Scope, quotation and stage snapshots</summary>
                  <pre className="mt-3 max-h-80 overflow-auto rounded bg-limestone/60 p-3 text-[11px]">{JSON.stringify({
                    scope: selectedAgreement.scopeSnapshot,
                    quote: selectedAgreement.quoteSnapshot,
                    stages: selectedAgreement.stageSnapshot,
                    contractor: selectedAgreement.contractorDetails,
                  }, null, 2)}</pre>
                </details>
                {selectedAgreement.status === 'accepted' ? (
                  <p className="rounded-sm bg-forest/10 px-4 py-3 text-sm text-forest">Accepted agreements are immutable. Use an amendment version for changes.</p>
                ) : null}
                <div className="flex flex-wrap gap-3 border-t border-line pt-4">
                  <button className="cc-btn-primary" disabled={busy || selectedAgreement.status !== 'awaiting_contractor'} onClick={() => applyAgreementAction({ id: selectedAgreement.id, mode: 'accept', reason: '', timeline: '', warranty: '' })} type="button">
                    {selectedAgreement.status === 'awaiting_contractor' ? 'Accept agreement' : 'Not awaiting your acceptance'}
                  </button>
                  <button className="cc-btn-ghost" disabled={busy || selectedAgreement.status === 'accepted' || selectedAgreement.status === 'cancelled'} onClick={() => setAgreementAction({ id: selectedAgreement.id, mode: 'cancel', reason: '', timeline: '', warranty: '' })} type="button">Cancel</button>
                  <button className="cc-btn-ghost" disabled={busy || selectedAgreement.status === 'cancelled'} onClick={() => setAgreementAction({ id: selectedAgreement.id, mode: 'amend', reason: '', timeline: '', warranty: '' })} type="button">Propose amendment</button>
                </div>
                {agreementAction.id && agreementAction.mode !== 'accept' ? (
                  <div className="space-y-3 rounded-sm border border-line bg-white p-4">
                    <p className="text-sm font-semibold">{agreementAction.mode === 'cancel' ? 'Cancel agreement' : 'Create amendment version'}</p>
                    <Field label="Reason"><input className="cc-input text-xs" value={agreementAction.reason} onChange={(e) => setAgreementAction({ ...agreementAction, reason: e.target.value })} /></Field>
                    {agreementAction.mode === 'amend' ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Revised timeline"><input className="cc-input text-xs" value={agreementAction.timeline} onChange={(e) => setAgreementAction({ ...agreementAction, timeline: e.target.value })} /></Field>
                        <Field label="Revised warranty"><input className="cc-input text-xs" value={agreementAction.warranty} onChange={(e) => setAgreementAction({ ...agreementAction, warranty: e.target.value })} /></Field>
                      </div>
                    ) : null}
                    <button className="cc-btn-primary" disabled={busy || !agreementAction.reason.trim()} onClick={applyAgreementAction} type="button">Confirm</button>
                  </div>
                ) : null}
              </>
            ) : <EmptyState>Select an agreement to review it.</EmptyState>}
          </div>
        </div>
      ) : null}
    </section>
  );
}
