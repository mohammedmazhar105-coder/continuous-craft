import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../api.js';
import WhatsAppButton from '../shared/WhatsAppButton.jsx';

const emptyScope = {
  status: 'under_review',
  contactMethod: 'call',
  contactAt: '',
  measurements: [{ room: '', measurement: '', notes: '' }],
  roomRequirements: [{ room: '', requirement: '' }],
  includedWork: '',
  excludedWork: '',
  materialExpectations: '',
  notes: '',
};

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
    draft: 'bg-limestone text-ink/70', open: 'bg-brass/15 text-brass', closed: 'bg-ink/10 text-ink/70',
    incomplete: 'bg-limestone text-ink/70', under_review: 'bg-brass/15 text-brass', ready: 'bg-forest/15 text-forest',
    pending: 'bg-brass/15 text-brass', approved: 'bg-forest/15 text-forest', rejected: 'bg-red-100 text-red-800',
    paused: 'bg-ink/10 text-ink/70', undecided: 'bg-limestone text-ink/70', selected: 'bg-forest/15 text-forest',
    awaiting_homeowner: 'bg-brass/15 text-brass', awaiting_contractor: 'bg-brass/15 text-brass',
    accepted: 'bg-forest/15 text-forest', cancelled: 'bg-red-100 text-red-800', invited: 'bg-brass/15 text-brass',
    quoted: 'bg-forest/15 text-forest', expired: 'bg-ink/10 text-ink/70',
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

function ScopeForm({ value, onChange, onSubmit, busy }) {
  function updateRow(key, index, field, fieldValue) {
    const rows = [...value[key]];
    rows[index] = { ...rows[index], [field]: fieldValue };
    onChange({ ...value, [key]: rows });
  }

  return (
    <form className="space-y-6" onSubmit={onSubmit}>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Scope status">
          <select className="cc-input" value={value.status} onChange={(e) => onChange({ ...value, status: e.target.value })}>
            <option value="incomplete">Incomplete</option>
            <option value="under_review">Under review</option>
            <option value="ready">Ready for quotation</option>
          </select>
        </Field>
        <Field label="Contact method">
          <select className="cc-input" value={value.contactMethod} onChange={(e) => onChange({ ...value, contactMethod: e.target.value })}>
            <option value="call">Call</option>
            <option value="visit">Site visit</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Contact date"><input className="cc-input" type="date" value={value.contactAt} onChange={(e) => onChange({ ...value, contactAt: e.target.value })} /></Field>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="cc-label">Measurements</p>
          <button className="text-xs font-semibold text-forest" onClick={() => onChange({ ...value, measurements: [...value.measurements, { room: '', measurement: '', notes: '' }] })} type="button">Add room</button>
        </div>
        <div className="space-y-3">
          {value.measurements.map((row, index) => (
            <div className="grid gap-3 sm:grid-cols-3" key={`measurement-${index}`}>
              <input className="cc-input" placeholder="Room" value={row.room} onChange={(e) => updateRow('measurements', index, 'room', e.target.value)} />
              <input className="cc-input" placeholder="Measurement" value={row.measurement} onChange={(e) => updateRow('measurements', index, 'measurement', e.target.value)} />
              <input className="cc-input" placeholder="Notes" value={row.notes} onChange={(e) => updateRow('measurements', index, 'notes', e.target.value)} />
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="cc-label">Room-wise requirements</p>
          <button className="text-xs font-semibold text-forest" onClick={() => onChange({ ...value, roomRequirements: [...value.roomRequirements, { room: '', requirement: '' }] })} type="button">Add requirement</button>
        </div>
        <div className="space-y-3">
          {value.roomRequirements.map((row, index) => (
            <div className="grid gap-3 sm:grid-cols-2" key={`requirement-${index}`}>
              <input className="cc-input" placeholder="Room" value={row.room} onChange={(e) => updateRow('roomRequirements', index, 'room', e.target.value)} />
              <input className="cc-input" placeholder="Requirement" value={row.requirement} onChange={(e) => updateRow('roomRequirements', index, 'requirement', e.target.value)} />
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Included work" hint="Comma separated"><input className="cc-input" value={value.includedWork} onChange={(e) => onChange({ ...value, includedWork: e.target.value })} /></Field>
        <Field label="Excluded work" hint="Comma separated"><input className="cc-input" value={value.excludedWork} onChange={(e) => onChange({ ...value, excludedWork: e.target.value })} /></Field>
        <Field label="Material expectations" hint="Comma separated"><input className="cc-input" value={value.materialExpectations} onChange={(e) => onChange({ ...value, materialExpectations: e.target.value })} /></Field>
      </div>
      <Field label="Scope notes"><textarea className="cc-input" rows="4" value={value.notes} onChange={(e) => onChange({ ...value, notes: e.target.value })} /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <button className="cc-btn-primary" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save new scope version'}</button>
        <span className="text-xs text-ink/70">Every save creates a new version. Submitted quotations keep the scope they were written against.</span>
      </div>
    </form>
  );
}

export default function AdminWork() {
  const [section, setSection] = useState('briefs');
  const [briefs, setBriefs] = useState([]);
  const [selectedBriefId, setSelectedBriefId] = useState('');
  const [brief, setBrief] = useState(null);
  const [scopes, setScopes] = useState([]);
  const [scopeForm, setScopeForm] = useState(emptyScope);
  const [invitations, setInvitations] = useState([]);
  const [contractors, setContractors] = useState([]);
  const [inviteScopeId, setInviteScopeId] = useState('');
  const [inviteSelection, setInviteSelection] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [quoteHistory, setQuoteHistory] = useState(null);
  const [quoteReset, setQuoteReset] = useState({ id: '', reason: '' });
  const [inviteReplacement, setInviteReplacement] = useState({ id: '', contractorId: '' });
  const [agreements, setAgreements] = useState([]);
  const [agreementAction, setAgreementAction] = useState({ id: '', mode: '', reason: '', timeline: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const loadBriefs = useCallback(async () => {
    try {
      const data = await api('/admin/briefs');
      setBriefs(data.briefs || []);
      return data.briefs || [];
    } catch (err) { setError(err.message); return []; }
  }, []);

  const loadContractors = useCallback(async () => {
    try {
      const data = await api('/admin/contractors');
      setContractors(data.contractors || []);
    } catch (err) { setError(err.message); }
  }, []);

  const loadQuotes = useCallback(async () => {
    try {
      const data = await api('/admin/quotes');
      setQuotes(data.quotes || []);
    } catch (err) { setError(err.message); }
  }, []);

  const loadAgreements = useCallback(async () => {
    try {
      const data = await api('/admin/agreements');
      setAgreements(data.agreements || []);
    } catch (err) { setError(err.message); }
  }, []);

  const loadBrief = useCallback(async (briefId) => {
    if (!briefId) {
      setBrief(null);
      setScopes([]);
      setInvitations([]);
      return;
    }
    try {
      const [one, scopeData, invitationData] = await Promise.all([
        api(`/admin/briefs/${briefId}`),
        api(`/admin/briefs/${briefId}/scopes`),
        api(`/admin/briefs/${briefId}/invitations`),
      ]);
      setBrief(one.brief);
      setScopes(scopeData.scopes || []);
      setInvitations(invitationData.invitations || []);
      const latest = (scopeData.scopes || [])[0];
      if (latest) {
        setInviteScopeId(latest.status === 'ready' ? latest.id : '');
        setScopeForm({
          status: latest.status || 'under_review',
          contactMethod: latest.contactMethod || 'call',
          contactAt: inputDate(latest.contactAt),
          measurements: asList(latest.measurements).length ? asList(latest.measurements).map((item) => ({
            room: item.room || '', measurement: item.measurement || '', notes: item.notes || '',
          })) : [{ room: '', measurement: '', notes: '' }],
          roomRequirements: asList(latest.roomRequirements).length ? asList(latest.roomRequirements).map((item) => ({
            room: item.room || '', requirement: item.requirement || '',
          })) : [{ room: '', requirement: '' }],
          includedWork: asList(latest.includedWork).join(', '),
          excludedWork: asList(latest.excludedWork).join(', '),
          materialExpectations: asList(latest.materialExpectations).join(', '),
          notes: latest.notes || '',
        });
      }
    } catch (err) { setError(err.message); }
  }, []);

  useEffect(() => {
    loadBriefs();
    loadContractors();
    loadQuotes();
    loadAgreements();
  }, [loadBriefs, loadContractors, loadQuotes, loadAgreements]);

  useEffect(() => {
    if (!selectedBriefId && briefs.length) setSelectedBriefId(briefs[0].id);
    if (selectedBriefId && !briefs.some((item) => item.id === selectedBriefId)) setSelectedBriefId(briefs[0]?.id || '');
  }, [briefs, selectedBriefId]);

  useEffect(() => { loadBrief(selectedBriefId); }, [selectedBriefId, loadBrief]);

  async function run(task, successMessage) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
      if (successMessage) setNotice(successMessage);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveScope(event) {
    event.preventDefault();
    await run(async () => {
      const payload = {
        ...scopeForm,
        contactAt: scopeForm.contactAt ? new Date(scopeForm.contactAt).toISOString() : null,
        measurements: scopeForm.measurements.filter((row) => row.room.trim() && row.measurement.trim()),
        roomRequirements: scopeForm.roomRequirements.filter((row) => row.room.trim() && row.requirement.trim()),
        includedWork: split(scopeForm.includedWork),
        excludedWork: split(scopeForm.excludedWork),
        materialExpectations: split(scopeForm.materialExpectations),
      };
      const result = await apiJson(`/admin/briefs/${selectedBriefId}/scopes`, 'POST', payload);
      await loadBrief(selectedBriefId);
      await loadBriefs();
      setInviteScopeId(result.scope.status === 'ready' ? result.scope.id : '');
    }, 'New scope version recorded.');
  }

  async function sendInvitations() {
    await run(async () => {
      await apiJson(`/admin/briefs/${selectedBriefId}/invitations`, 'POST', {
        scopeVersionId: inviteScopeId,
        contractorIds: inviteSelection,
      });
      setInviteSelection([]);
      await loadBrief(selectedBriefId);
      await loadBriefs();
    }, 'Contractors invited to quote.');
  }

  async function showQuoteHistory(quoteId) {
    await run(async () => {
      const data = await api(`/admin/quotes/${quoteId}/history`);
      setQuoteHistory({ quoteId, ...data });
    });
  }

  async function resetQuote() {
    await run(async () => {
      await apiJson(`/admin/quotes/${quoteReset.id}/reset`, 'POST', { reason: quoteReset.reason });
      setQuoteReset({ id: '', reason: '' });
      await loadQuotes();
    }, 'Quotation returned to the contractor for rework.');
  }

  async function replaceDeclinedInvitation() {
    await run(async () => {
      await apiJson(`/admin/invitations/${inviteReplacement.id}/replace`, 'POST', {
        contractorId: inviteReplacement.contractorId,
      });
      setInviteReplacement({ id: '', contractorId: '' });
      await loadBrief(selectedBriefId);
      await loadBriefs();
    }, 'Invitation replaced.');
  }

  async function applyAgreementAction() {
    await run(async () => {
      if (agreementAction.mode === 'cancel') {
        await apiJson(`/admin/agreements/${agreementAction.id}/cancel`, 'POST', { action: 'cancel', reason: agreementAction.reason });
      } else {
        const payload = { reason: agreementAction.reason };
        if (agreementAction.timeline) payload.timeline = agreementAction.timeline;
        await apiJson(`/admin/agreements/${agreementAction.id}/amend`, 'POST', payload);
      }
      setAgreementAction({ id: '', mode: '', reason: '', timeline: '' });
      await loadAgreements();
    }, agreementAction.mode === 'cancel' ? 'Agreement cancelled.' : 'New agreement version created.');
  }

  const eligible = contractors.filter((contractor) =>
    contractor.status === 'active' && contractor.approvalStatus === 'approved' &&
    Number(contractor.verificationLevel) >= Number(brief?.requiredVerificationLevel || 1)
  );
  const readyScopes = scopes.filter((scope) => scope.status === 'ready');

  return (
    <section className="mt-8">
      <Tabs
        tab={section}
        setTab={setSection}
        tabs={[
          { key: 'briefs', label: 'Incoming briefs' },
          { key: 'scope', label: 'Scope check' },
          { key: 'invitations', label: 'Invitations' },
          { key: 'quotes', label: 'Quote monitoring' },
          { key: 'agreements', label: 'Agreements' },
        ]}
      />
      <Notice error={error} notice={notice} />

      {section === 'briefs' ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
          <aside className="cc-card p-4">
            <h2 className="font-display text-xl">Briefs</h2>
            {briefs.length === 0 ? <div className="mt-4"><EmptyState>No briefs submitted</EmptyState></div> : (
              <ul className="mt-4 space-y-2">
                {briefs.map((item) => (
                  <li key={item.id}>
                    <button className={`w-full rounded-sm border px-3 py-3 text-left ${selectedBriefId === item.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`} onClick={() => setSelectedBriefId(item.id)} type="button">
                      <span className="block text-sm font-semibold">{item.title || 'Untitled brief'}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70"><StatusBadge status={item.status} /> {item.location}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="cc-card p-6">
            {brief ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <h3 className="font-display text-2xl">{brief.title}</h3>
                  <StatusBadge status={brief.status} />
                </div>
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-ink/70">Homeowner</dt><dd>{brief.homeownerName} · {brief.homeownerEmail || '—'}</dd></div>
                  <div><dt className="text-ink/70">Phone</dt><dd>{brief.phone}</dd></div>
                  <div><dt className="text-ink/70">Location</dt><dd>{brief.location} · {brief.areaSqft} sq ft</dd></div>
                  <div><dt className="text-ink/70">Budget</dt><dd>{money(brief.budgetMin)} – {money(brief.budgetMax)}</dd></div>
                  <div><dt className="text-ink/70">Project type</dt><dd>{brief.projectType}</dd></div>
                  <div><dt className="text-ink/70">Preferred package</dt><dd>{brief.preferredPackage}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-ink/70">Required work</dt><dd>{asList(brief.requiredWork).join(', ')}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-ink/70">Description</dt><dd>{brief.description}</dd></div>
                  {brief.additionalRequirements ? <div className="sm:col-span-2"><dt className="text-ink/70">Additional requirements</dt><dd>{brief.additionalRequirements}</dd></div> : null}
                </dl>
                {brief.phone ? (
                  <div className="rounded-sm border border-line bg-white p-4 text-sm">
                    <p className="font-semibold">Message the homeowner</p>
                    <p className="mt-1 text-xs text-ink/70">Edit the prefilled text before opening WhatsApp. Nothing is recorded on the platform.</p>
                    <div className="mt-3">
                      <WhatsAppButton
                        editable
                        label="Message homeowner on WhatsApp"
                        message={`Hello ${brief.homeownerName || 'there'}, this is Continuous Craft about your brief "${brief.title || 'your project'}".`}
                        phone={brief.phone}
                      />
                    </div>
                  </div>
                ) : null}
                {asList(brief.photos).length ? (
                  <div>
                    <h4 className="text-sm font-semibold">Reference photos</h4>
                    <ul className="mt-2 space-y-1 text-sm">
                      {asList(brief.photos).map((photo) => (
                        <li key={photo.id}>
                          <a className="font-semibold text-forest underline" href={photo.viewUrl} rel="noreferrer" target="_blank">
                            {photo.caption || 'Reference photo'}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p className="text-xs text-ink/70">Contact the homeowner outside the platform when a scope check needs clarification.</p>
              </div>
            ) : <EmptyState>Select a brief to review it.</EmptyState>}
          </div>
        </div>
      ) : null}

      {section === 'scope' ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[280px_1fr]">
          <aside className="cc-card p-4">
            <h2 className="font-display text-xl">Scope versions</h2>
            <p className="mt-1 text-xs text-ink/70">{brief?.title || 'Select a brief'}</p>
            {scopes.length === 0 ? <div className="mt-4"><EmptyState>No versions yet</EmptyState></div> : (
              <ul className="mt-4 space-y-2">
                {scopes.map((scope) => (
                  <li className="rounded-sm border border-line bg-white p-3 text-xs" key={scope.id}>
                    <div className="flex items-center justify-between"><strong>Version {scope.version}</strong><StatusBadge status={scope.status} /></div>
                    <p className="mt-1 text-ink/70">{scope.contactMethod} · {dateOf(scope.contactAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div className="cc-card p-6">
            {brief ? <ScopeForm value={scopeForm} onChange={setScopeForm} onSubmit={saveScope} busy={busy} /> : <EmptyState>Select a brief first.</EmptyState>}
          </div>
        </div>
      ) : null}

      {section === 'invitations' ? (
        <div className="cc-card mt-6 space-y-6 p-6">
          <div>
            <h2 className="font-display text-2xl">Invite contractors</h2>
            <p className="mt-1 text-xs text-ink/70">Invite 1–3 eligible contractors against one approved scope version. Eligibility is enforced on the server.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Brief"><input className="cc-input" readOnly value={brief?.title || 'Select a brief from Incoming briefs'} /></Field>
            <Field label="Approved scope version">
              <select className="cc-input" value={inviteScopeId} onChange={(e) => setInviteScopeId(e.target.value)}>
                <option value="">Select a ready version</option>
                {readyScopes.map((scope) => <option key={scope.id} value={scope.id}>Version {scope.version}</option>)}
              </select>
            </Field>
          </div>
          <fieldset className="rounded-sm border border-line p-4">
            <legend className="cc-label">Eligible contractors (maximum 3)</legend>
            {eligible.length === 0 ? <EmptyState>No eligible approved contractors</EmptyState> : (
              <div className="grid gap-2 sm:grid-cols-2">
                {eligible.map((contractor) => (
                  <label className="flex items-start gap-2 text-sm" key={contractor.id}>
                    <input
                      type="checkbox"
                      checked={inviteSelection.includes(contractor.id)}
                      onChange={() => setInviteSelection((current) => current.includes(contractor.id) ? current.filter((id) => id !== contractor.id) : [...current, contractor.id])}
                    />
                    <span>
                      <strong>{contractor.businessName}</strong>
                      <span className="block text-xs text-ink/70">Level {contractor.verificationLevel} · {contractor.status} · approved profile</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <button className="cc-btn-primary" disabled={busy || !inviteScopeId || inviteSelection.length === 0 || inviteSelection.length > 3} onClick={sendInvitations} type="button">Send invitations</button>
          <div>
            <h3 className="font-display text-lg">Existing invitations</h3>
            {invitations.length === 0 ? <div className="mt-3"><EmptyState>No invitations yet</EmptyState></div> : (
              <ul className="mt-3 divide-y divide-line rounded-sm border border-line bg-white">
                {invitations.map((item) => (
                  <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" key={item.id}>
                    <span>{item.contractor?.businessName || 'Contractor'}</span>
                    <span className="flex items-center gap-2 text-xs text-ink/70">
                      <StatusBadge status={item.status} /> scope {scopes.find((scope) => scope.id === item.scopeVersionId)?.version || '—'}
                      {['declined', 'expired'].includes(item.status) ? (
                        <button className="font-semibold text-forest" disabled={busy} onClick={() => setInviteReplacement({ id: item.id, contractorId: '' })} type="button">Replace</button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {inviteReplacement.id ? (
            <div className="space-y-3 rounded-sm border border-line bg-white p-4">
              <p className="text-sm font-semibold">Replace invitation with an eligible contractor</p>
              <Field label="Contractor">
                <select className="cc-input" value={inviteReplacement.contractorId} onChange={(event) => setInviteReplacement({ ...inviteReplacement, contractorId: event.target.value })}>
                  <option value="">Select a contractor</option>
                  {eligible
                    .filter((contractor) => !invitations.some((invitation) => invitation.contractorId === contractor.id))
                    .map((contractor) => <option key={contractor.id} value={contractor.id}>{contractor.businessName}</option>)}
                </select>
              </Field>
              <div className="flex gap-2">
                <button className="cc-btn-primary" disabled={busy || !inviteReplacement.contractorId} onClick={replaceDeclinedInvitation} type="button">Replace</button>
                <button className="cc-btn-ghost" disabled={busy} onClick={() => setInviteReplacement({ id: '', contractorId: '' })} type="button">Cancel</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === 'quotes' ? (
        <div className="cc-card mt-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl">Quote monitoring</h2>
              <p className="mt-1 text-xs text-ink/70">Approve or reject submitted quotes in the Approvals tab. Homeowners see only approved versions.</p>
            </div>
            <button className="cc-btn-ghost" disabled={busy} onClick={loadQuotes} type="button">Refresh</button>
          </div>
          {quotes.length === 0 ? <div className="mt-6"><EmptyState>No quotations submitted</EmptyState></div> : (
            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wider text-ink/70">
                  <th className="p-3">Brief</th><th className="p-3">Contractor</th><th className="p-3">Amount</th><th className="p-3">Review</th><th className="p-3">Homeowner</th><th className="p-3">History</th>
                </tr></thead>
                <tbody>
                  {quotes.map((quote) => (
                    <tr className="border-b border-line/60" key={quote.id}>
                      <td className="p-3">{briefs.find((item) => item.id === quote.briefId)?.title || quote.briefId}</td>
                      <td className="p-3">{quote.contractor?.businessName || '—'}</td>
                      <td className="p-3">{money(quote.amount)}</td>
                      <td className="p-3"><StatusBadge status={quote.approvalStatus} /></td>
                      <td className="p-3"><StatusBadge status={quote.homeownerDecision} /></td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-3">
                          <button className="text-xs font-semibold text-forest" disabled={busy} onClick={() => showQuoteHistory(quote.id)} type="button">View</button>
                          {quote.approvalStatus === 'approved' ? (
                            <button className="text-xs font-semibold text-red-700" disabled={busy} onClick={() => setQuoteReset({ id: quote.id, reason: '' })} type="button">Return for rework</button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {quoteReset.id ? (
            <div className="mt-4 space-y-3 rounded-sm border border-line bg-white p-4">
              <p className="text-sm font-semibold">Return approved quotation for rework</p>
              <p className="text-xs text-ink/70">The approved snapshot is cleared and the contractor can correct stage numbering and resubmit. Quotations already used in an agreement or project are blocked by the server.</p>
              <Field label="Reason"><input className="cc-input text-xs" value={quoteReset.reason} onChange={(event) => setQuoteReset({ ...quoteReset, reason: event.target.value })} /></Field>
              <div className="flex gap-2">
                <button className="cc-btn-primary" disabled={busy || !quoteReset.reason.trim()} onClick={resetQuote} type="button">Return for rework</button>
                <button className="cc-btn-ghost" disabled={busy} onClick={() => setQuoteReset({ id: '', reason: '' })} type="button">Cancel</button>
              </div>
            </div>
          ) : null}
          {quoteHistory ? (
            <div className="mt-6 rounded-sm border border-line bg-white p-4">
              <h3 className="font-display text-lg">Quotation history</h3>
              <ol className="mt-3 space-y-2 text-xs text-ink/70">
                {quoteHistory.history.map((entry) => (
                  <li className="flex flex-wrap gap-2 border-b border-line pb-2 last:border-0" key={entry.id}>
                    <span>{dateOf(entry.changedAt)}</span><span>{entry.fromStatus || '—'} → <strong>{entry.toStatus}</strong></span><span className="text-ink/70">{entry.actorEmail}</span>
                  </li>
                ))}
              </ol>
              <h4 className="mt-4 text-sm font-semibold">Submitted versions</h4>
              <ul className="mt-2 space-y-2 text-xs">
                {quoteHistory.versions.map((version) => (
                  <li key={version.id}>Version {version.version} · {money(version.snapshot?.amount)} · {dateOf(version.createdAt)}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === 'agreements' ? (
        <div className="cc-card mt-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl">Agreement monitoring</h2>
              <p className="mt-1 text-xs text-ink/70">Accepted agreements are immutable. Amendments create a new version requiring both acceptances.</p>
            </div>
            <button className="cc-btn-ghost" disabled={busy} onClick={loadAgreements} type="button">Refresh</button>
          </div>
          {agreements.length === 0 ? <div className="mt-6"><EmptyState>No agreements yet</EmptyState></div> : (
            <ul className="mt-6 space-y-3">
              {agreements.map((item) => (
                <li className="rounded-sm border border-line bg-white p-4" key={item.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold">Version {item.version} · {money(item.agreedAmount)}</p>
                      <p className="mt-1 text-xs text-ink/70">Brief {briefs.find((briefItem) => briefItem.id === item.briefId)?.title || item.briefId} · homeowner accepted {dateOf(item.homeownerAcceptedAt)} · contractor accepted {dateOf(item.contractorAcceptedAt)}</p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy || item.status === 'accepted' || item.status === 'cancelled'} onClick={() => setAgreementAction({ id: item.id, mode: 'cancel', reason: '', timeline: '' })} type="button">Cancel</button>
                    <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy || item.status === 'cancelled'} onClick={() => setAgreementAction({ id: item.id, mode: 'amend', reason: '', timeline: '' })} type="button">Amend</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {agreementAction.id ? (
            <div className="mt-6 space-y-3 rounded-sm border border-line bg-white p-4">
              <p className="text-sm font-semibold">{agreementAction.mode === 'cancel' ? 'Cancel agreement' : 'Create amendment version'}</p>
              <Field label="Reason"><input className="cc-input text-xs" value={agreementAction.reason} onChange={(e) => setAgreementAction({ ...agreementAction, reason: e.target.value })} /></Field>
              {agreementAction.mode === 'amend' ? <Field label="Revised timeline"><input className="cc-input text-xs" value={agreementAction.timeline} onChange={(e) => setAgreementAction({ ...agreementAction, timeline: e.target.value })} /></Field> : null}
              <div className="flex gap-2">
                <button className="cc-btn-primary" disabled={busy || !agreementAction.reason.trim()} onClick={applyAgreementAction} type="button">Confirm</button>
                <button className="cc-btn-ghost" disabled={busy} onClick={() => setAgreementAction({ id: '', mode: '', reason: '', timeline: '' })} type="button">Close</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
