import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, apiJson, PASSWORD_CHANGE_EVENT } from '../api.js';
import { HomeownerProjects } from '../phase5/Phase5Panels.jsx';
import { countOf, useResource } from '../shared/DashboardUI.jsx';
import { ChangePasswordPanel, ChangePasswordScreen } from '../shared/ChangePasswordPanel.jsx';
import { AgreementWhatsApp } from '../shared/WhatsAppButton.jsx';
import { validateEmail, validateIndianMobile } from '../shared/validation.js';
import HomeownerDashboard from './HomeownerDashboard.jsx';
import ProjectWorkspace from './ProjectWorkspace.jsx';
import { SavedContractorsPanel } from './SavedContractors.jsx';
import { MessagesPanel, NotificationsPanel } from './MessagesNotifications.jsx';
import PaymentsFeesPanel from './PaymentsFees.jsx';
import ReviewsPanel from './Reviews.jsx';
import SupportPanel from './SupportPanel.jsx';

const PROJECT_TYPES = [
  ['full_home_interiors', 'Full home interiors'],
  ['modular_kitchen', 'Modular kitchen'],
  ['wardrobes', 'Wardrobes'],
  ['living_room', 'Living room'],
  ['false_ceiling', 'False ceiling'],
  ['painting', 'Painting'],
  ['other', 'Other interior work'],
];

const PROPERTY_TYPES = [
  ['apartment', 'Apartment / flat'],
  ['independent_house', 'Independent house'],
  ['villa', 'Villa'],
  ['other', 'Other'],
];

const PACKAGE_LEVELS = [
  ['basic', 'Basic'],
  ['standard', 'Standard'],
  ['premium', 'Premium'],
];

const WORK_OPTIONS = [
  'Modular kitchen',
  'Wardrobes',
  'Living room',
  'False ceiling',
  'Painting',
  'Electrical and lighting',
  'Flooring',
  'Other interior work',
];

const emptyBrief = {
  homeownerName: '',
  phone: '',
  title: '',
  description: '',
  location: '',
  areaSqft: 1200,
  propertyType: 'apartment',
  flatSize: '3BHK',
  bedrooms: 3,
  projectType: 'modular_kitchen',
  requiredWork: [],
  budgetMin: 200000,
  budgetMax: 500000,
  preferredPackage: 'standard',
  expectedStart: '',
  additionalRequirements: '',
};

function labelOf(options, value) {
  const found = options.find(([key]) => key === value);
  return found ? found[1] : value || '—';
}

function dateOf(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(number);
}

function asList(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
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

function FieldError({ message }) {
  return message ? <span className="mt-1 block text-xs text-red-700">{message}</span> : null;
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
    draft: 'bg-limestone text-ink/70',
    open: 'bg-brass/15 text-brass',
    closed: 'bg-ink/10 text-ink/70',
    incomplete: 'bg-limestone text-ink/70',
    under_review: 'bg-brass/15 text-brass',
    ready: 'bg-forest/15 text-forest',
    pending: 'bg-brass/15 text-brass',
    approved: 'bg-forest/15 text-forest',
    rejected: 'bg-red-100 text-red-800',
    paused: 'bg-ink/10 text-ink/70',
    undecided: 'bg-limestone text-ink/70',
    selected: 'bg-forest/15 text-forest',
    awaiting_homeowner: 'bg-brass/15 text-brass',
    awaiting_contractor: 'bg-brass/15 text-brass',
    accepted: 'bg-forest/15 text-forest',
    cancelled: 'bg-red-100 text-red-800',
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
        <button
          className={`cc-btn ${tab === item.key ? 'bg-forest text-white' : 'border border-line bg-white text-ink'}`}
          key={item.key}
          onClick={() => setTab(item.key)}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}

function Auth({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const emailError = form.email ? validateEmail(form.email) : '';
  const phoneError = mode === 'register' && form.phone ? validateIndianMobile(form.phone) : '';

  async function submit(event) {
    event.preventDefault();
    const message = mode === 'register' ? phoneError || emailError : emailError;
    if (message) {
      setError(message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = mode === 'register' ? form : { email: form.email, password: form.password };
      await apiJson(mode === 'register' ? '/auth/register' : '/auth/login', 'POST', payload);
      await onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center px-6 py-16">
      <div className="w-full">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Continuous Craft</p>
        <h1 className="mt-3 font-display text-4xl text-ink">Homeowner workspace</h1>
        <p className="mt-2 text-sm text-ink/70">
          Submit a project brief, review the documented scope and compare quotes from invited contractors.
        </p>
        <div className="cc-card mt-8 space-y-5 p-6">
          <div className="flex gap-2">
            <button className={`cc-btn flex-1 ${mode === 'login' ? 'bg-forest text-white' : 'border border-line bg-white'}`} onClick={() => setMode('login')} type="button">Sign in</button>
            <button className={`cc-btn flex-1 ${mode === 'register' ? 'bg-forest text-white' : 'border border-line bg-white'}`} onClick={() => setMode('register')} type="button">Register</button>
          </div>
          <form className="space-y-5" onSubmit={submit}>
            {mode === 'register' ? (
              <>
                <Field label="Name"><input className="cc-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
                <Field label="Phone" hint={phoneError ? undefined : '10 digits, optionally prefixed with 0, 91 or +91.'}>
                  <input
                    aria-invalid={Boolean(phoneError)}
                    autoComplete="tel"
                    className="cc-input"
                    inputMode="numeric"
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="9000000000"
                    required
                    type="tel"
                    value={form.phone}
                  />
                  <FieldError message={phoneError} />
                </Field>
              </>
            ) : null}
            <Field label="Email">
              <input aria-invalid={Boolean(emailError)} className="cc-input" onChange={(e) => setForm({ ...form, email: e.target.value })} required type="email" value={form.email} />
              <FieldError message={emailError} />
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 8 characters.' : undefined}>
              <input className="cc-input" type="password" minLength={mode === 'register' ? 8 : 1} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            </Field>
            {error ? <p className="text-sm text-red-700">{error}</p> : null}
            <button className="cc-btn-primary w-full" disabled={busy} type="submit">{busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
          </form>
          <p className="text-xs text-ink/70">Password-based accounts use the existing local session. No OTP is used.</p>
        </div>
      </div>
    </main>
  );
}

function BriefForm({ onSubmit, busy }) {
  const [form, setForm] = useState(emptyBrief);
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const phoneError = form.phone ? validateIndianMobile(form.phone) : '';

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === 'phone') setError('');
  }

  function toggleWork(work) {
    setForm((current) => ({
      ...current,
      requiredWork: current.requiredWork.includes(work)
        ? current.requiredWork.filter((item) => item !== work)
        : [...current.requiredWork, work],
    }));
  }

  function submit(saveAsDraft) {
    const message = validateIndianMobile(form.phone);
    if (message) {
      setError(message);
      return;
    }
    setError('');
    onSubmit({ ...form, saveAsDraft }, files);
  }

  return (
    <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); submit(false); }}>
      <div>
        <h2 className="font-display text-2xl">New project brief</h2>
        <p className="mt-1 text-xs text-ink/70">
          Continuous Craft checks the scope before inviting 1–3 eligible contractors to quote. Milestone payments are made to Continuous Craft and released to the contractor by admin record.
        </p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Homeowner name"><input className="cc-input" value={form.homeownerName} onChange={(e) => set('homeownerName', e.target.value)} required /></Field>
        <Field label="Phone number" hint={phoneError ? undefined : '10 digits, optionally prefixed with 0, 91 or +91.'}>
          <input
            aria-invalid={Boolean(phoneError)}
            autoComplete="tel"
            className="cc-input"
            inputMode="numeric"
            onChange={(e) => set('phone', e.target.value)}
            placeholder="9000000000"
            required
            type="tel"
            value={form.phone}
          />
          <FieldError message={phoneError || error} />
        </Field>
        <Field label="Brief title"><input className="cc-input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Kitchen and wardrobes" required /></Field>
        <Field label="Location in Bengaluru"><input className="cc-input" value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="Indiranagar, Bengaluru" required /></Field>
        <Field label="Area (sq ft)"><input className="cc-input" type="number" min="1" value={form.areaSqft} onChange={(e) => set('areaSqft', Number(e.target.value))} required /></Field>
        <Field label="Property type">
          <select className="cc-input" value={form.propertyType} onChange={(e) => set('propertyType', e.target.value)}>
            {PROPERTY_TYPES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </Field>
        <Field label="Flat size"><input className="cc-input" value={form.flatSize} onChange={(e) => set('flatSize', e.target.value)} placeholder="3BHK" required /></Field>
        <Field label="Number of bedrooms"><input className="cc-input" type="number" min="0" max="20" value={form.bedrooms} onChange={(e) => set('bedrooms', Number(e.target.value))} required /></Field>
        <Field label="Project type">
          <select className="cc-input" value={form.projectType} onChange={(e) => set('projectType', e.target.value)}>
            {PROJECT_TYPES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </Field>
        <Field label="Preferred package">
          <select className="cc-input" value={form.preferredPackage} onChange={(e) => set('preferredPackage', e.target.value)}>
            {PACKAGE_LEVELS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </Field>
        <Field label="Minimum budget (INR)"><input className="cc-input" type="number" min="0" value={form.budgetMin} onChange={(e) => set('budgetMin', Number(e.target.value))} required /></Field>
        <Field label="Maximum budget (INR)"><input className="cc-input" type="number" min="0" value={form.budgetMax} onChange={(e) => set('budgetMax', Number(e.target.value))} required /></Field>
        <Field label="Expected project start"><input className="cc-input" type="date" value={form.expectedStart} onChange={(e) => set('expectedStart', e.target.value)} required /></Field>
      </div>
      <Field label="Description"><textarea className="cc-input" rows="4" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Describe the work and any constraints" required /></Field>
      <fieldset className="rounded-sm border border-line p-4">
        <legend className="cc-label">Required interior work</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {WORK_OPTIONS.map((work) => (
            <label className="flex items-center gap-2 text-sm" key={work}>
              <input type="checkbox" checked={form.requiredWork.includes(work)} onChange={() => toggleWork(work)} />
              {work}
            </label>
          ))}
        </div>
        {form.requiredWork.length === 0 ? <p className="mt-3 text-xs text-red-700">Select at least one type of work.</p> : null}
      </fieldset>
      <Field label="Additional requirements"><textarea className="cc-input" rows="3" value={form.additionalRequirements} onChange={(e) => set('additionalRequirements', e.target.value)} /></Field>
      <Field label="Reference photos" hint="Optional. JPG, PNG or WebP, up to 5 MB each. Stored privately with the brief.">
        <input className="cc-input" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setFiles(Array.from(e.target.files || []))} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <button className="cc-btn-primary" disabled={busy || form.requiredWork.length === 0} type="submit">{busy ? 'Saving…' : 'Submit brief'}</button>
        <button className="cc-btn-ghost" disabled={busy} onClick={() => submit(true)} type="button">Save as draft</button>
      </div>
    </form>
  );
}

function BriefDetail({ brief, scopes, photos, onScope, onQuotes, onSubmit, onClose, busy }) {
  if (!brief) return <EmptyState>Select a brief to see its details.</EmptyState>;
  const readyScopes = scopes.filter((scope) => scope.status === 'ready');
  const latestScope = scopes[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h3 className="font-display text-xl">{brief.title}</h3>
          <p className="mt-1 text-xs text-ink/70">Submitted {dateOf(brief.submittedAt)} · {brief.location}</p>
        </div>
        <StatusBadge status={brief.status} />
      </div>
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <div><dt className="text-ink/70">Project type</dt><dd>{labelOf(PROJECT_TYPES, brief.projectType)}</dd></div>
        <div><dt className="text-ink/70">Preferred package</dt><dd>{labelOf(PACKAGE_LEVELS, brief.preferredPackage)}</dd></div>
        <div><dt className="text-ink/70">Area</dt><dd>{brief.areaSqft} sq ft · {brief.flatSize} · {brief.bedrooms} bedrooms</dd></div>
        <div><dt className="text-ink/70">Budget</dt><dd>{money(brief.budgetMin)} – {money(brief.budgetMax)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/70">Required work</dt><dd>{asList(brief.requiredWork).join(', ') || '—'}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/70">Description</dt><dd>{brief.description || '—'}</dd></div>
        {brief.additionalRequirements ? <div className="sm:col-span-2"><dt className="text-ink/70">Additional requirements</dt><dd>{brief.additionalRequirements}</dd></div> : null}
      </dl>

      <div id="scope-versions">
        <h4 className="font-display text-lg">Scope versions</h4>
        {scopes.length === 0 ? (
          <div className="mt-3"><EmptyState>No scope has been recorded yet.</EmptyState></div>
        ) : (
          <ul className="mt-3 space-y-3">
            {scopes.map((scope) => (
              <li className="rounded-sm border border-line bg-white p-4" key={scope.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Version {scope.version}</p>
                  <StatusBadge status={scope.status} />
                </div>
                <p className="mt-1 text-xs text-ink/70">{scope.contactMethod || '—'} · {dateOf(scope.contactAt)}</p>
                <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                  <p><strong>Included:</strong> {asList(scope.includedWork).join(', ') || '—'}</p>
                  <p><strong>Excluded:</strong> {asList(scope.excludedWork).join(', ') || '—'}</p>
                  <p><strong>Materials:</strong> {asList(scope.materialExpectations).join(', ') || '—'}</p>
                  <p><strong>Measurements:</strong> {asList(scope.measurements).map((item) => `${item.room}: ${item.measurement}`).join('; ') || '—'}</p>
                  <p><strong>Room requirements:</strong> {asList(scope.roomRequirements).map((item) => `${item.room}: ${item.requirement}`).join('; ') || '—'}</p>
                  {scope.notes ? <p><strong>Notes:</strong> {scope.notes}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h4 className="font-display text-lg">Reference photos</h4>
        {photos.length === 0 ? (
          <div className="mt-3"><EmptyState>No reference photos uploaded.</EmptyState></div>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-3">
            {photos.map((photo) => (
              <li className="rounded-sm border border-line bg-white p-3 text-xs" key={photo.id}>
                <a className="font-semibold text-forest underline" href={photo.viewUrl} rel="noreferrer" target="_blank">{photo.caption || 'Reference photo'}</a>
                <p className="mt-1 text-ink/70">{dateOf(photo.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-3 border-t border-line pt-4">
        <button className="cc-btn-ghost" disabled={!latestScope || busy} onClick={onScope} type="button">Review latest scope</button>
        <button className="cc-btn-primary" disabled={!readyScopes.length || busy} onClick={onQuotes} type="button">Compare quotes ({brief.quoteCount || 0})</button>
        {brief.status === 'draft' ? <button className="cc-btn-primary" disabled={busy} onClick={onSubmit} type="button">Submit brief</button> : null}
        {brief.status === 'open' ? <button className="cc-btn-ghost" disabled={busy} onClick={onClose} type="button">Close brief</button> : null}
      </div>
    </div>
  );
}

export function QuoteTable({ quotes, brief, clarification, onClarify, onClarifyMessage, onSelect, onDecline, busy }) {
  if (quotes.length === 0) return <EmptyState>No approved quotations are available for this brief yet.</EmptyState>;

  const rows = [
    ['Contractor', (quote) => quote.contractor?.businessName || '—'],
    ['Verification level', (quote) => `Level ${quote.contractor?.verificationLevel ?? 0}`],
    ['Package', (quote) => labelOf(PACKAGE_LEVELS, quote.packageLevel)],
    ['Total', (quote) => money(quote.amount)],
    ['Labour', (quote) => money(quote.labourCost)],
    ['Materials', (quote) => money(quote.materialCost)],
    ['Material brand', (quote) => quote.materialBrand || '—'],
    ['Material specification', (quote) => quote.materialSpecification || '—'],
    ['Plywood grade', (quote) => quote.plywoodGrade || '—'],
    ['Laminate', (quote) => quote.laminateSpecification || '—'],
    ['Hardware', (quote) => quote.hardwareSpecification || '—'],
    ['Warranty', (quote) => quote.warranty || '—'],
    ['Exclusions', (quote) => asList(quote.exclusions).join(', ') || '—'],
    ['Duration', (quote) => quote.estimatedDuration || '—'],
    ['Stages', (quote) => asList(quote.proposedStages).map((stage) => `${stage.name} (${money(stage.amount)})`).join('; ') || '—'],
    ['Valid until', (quote) => dateOf(quote.validUntil)],
  ];

  const detailRows = rows.filter(([heading]) => heading !== 'Contractor');

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {quotes.map((quote) => {
        const businessName = quote.contractor?.businessName || 'Quotation';
        return (
          <article
            aria-label={`Quotation from ${businessName}`}
            className="rounded-sm border border-line bg-white p-4"
            key={quote.id}
          >
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
              <h4 className="font-display text-lg">{businessName}</h4>
              <StatusBadge status={quote.homeownerDecision} />
            </div>
            <dl className="mt-3 grid gap-2 text-sm">
              {detailRows.map(([heading, render]) => (
                <div className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)] gap-2" key={`${quote.id}-${heading}`}>
                  <dt className="text-ink/70">{heading}</dt>
                  <dd className="min-w-0 break-words">{render(quote)}</dd>
                </div>
              ))}
            </dl>
            <details className="mt-3 text-xs text-ink/70">
              <summary className="cursor-pointer font-semibold text-forest">View full details</summary>
              <pre className="mt-2 max-h-48 overflow-auto rounded bg-limestone/60 p-2 text-[11px]">{JSON.stringify(quote, null, 2)}</pre>
            </details>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={() => onClarify(quote.id)} type="button">Ask clarification</button>
              <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy || quote.homeownerDecision === 'rejected' || quote.homeownerDecision === 'selected' || (brief?.selectedQuoteId && brief.selectedQuoteId !== quote.id)} onClick={() => onSelect(quote.id)} type="button">Select</button>
              <button className="cc-btn-ghost px-3 py-1.5 text-xs" disabled={busy || quote.homeownerDecision === 'rejected' || quote.homeownerDecision === 'selected'} onClick={() => onDecline(quote.id)} type="button">Decline</button>
            </div>
            {clarification?.quoteId === quote.id ? (
              <div className="mt-3 space-y-2 rounded-sm border border-line bg-white p-2">
                <textarea aria-label={`Question for ${businessName}`} className="cc-input text-xs" rows="2" placeholder="Your question" value={clarification.message} onChange={(e) => onClarifyMessage(e.target.value)} />
                <button className="cc-btn-primary px-3 py-1.5 text-xs" disabled={busy || !clarification.message.trim()} onClick={() => onClarify(quote.id, true)} type="button">Send question</button>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

function AgreementDetail({ agreement, action, onActionChange, onAccept, onCancel, onAmend, busy }) {
  if (!agreement) return <EmptyState>Select an agreement to review it.</EmptyState>;
  const accepted = agreement.status === 'accepted';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h3 className="font-display text-xl">Agreement version {agreement.version}</h3>
          <p className="mt-1 text-xs text-ink/70">Created {dateOf(agreement.createdAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={agreement.status} />
          <a className="cc-btn-ghost px-3 py-1.5 text-xs" href={`/api/homeowner/agreements/${agreement.id}/pdf`} rel="noreferrer" target="_blank">Download PDF</a>
        </div>
      </div>
      <div className="rounded-sm border border-brass/30 bg-brass/5 p-4 text-sm">
        <p className="font-semibold">Fees are proposed business terms</p>
        <p className="mt-1 text-xs text-ink/70">
          {Number(agreement.homeownerFeeRate) === 0
            ? `No platform fee applies to the homeowner. Proposed contractor fee ${Number(agreement.contractorFeeRate) * 100}%.`
            : `Homeowner ${Number(agreement.homeownerFeeRate) * 100}% · Contractor ${Number(agreement.contractorFeeRate) * 100}%.`}
          {' '}They are not represented as legally approved and are not silently collected.
        </p>
        <p className="mt-2 text-xs text-ink/70">{agreement.feeTerms}</p>
      </div>
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <div><dt className="text-ink/70">Agreed amount</dt><dd>{money(agreement.agreedAmount)}</dd></div>
        <div><dt className="text-ink/70">Timeline</dt><dd>{agreement.timeline || '—'}</dd></div>
        <div><dt className="text-ink/70">Warranty</dt><dd>{agreement.warranty || '—'}</dd></div>
        <div><dt className="text-ink/70">Exclusions</dt><dd>{asList(agreement.exclusions).join(', ') || '—'}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/70">Payment terms</dt><dd>{agreement.paymentTerms}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/70">Cancellation</dt><dd>{agreement.cancellationConditions || '—'}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/70">Issue resolution</dt><dd>{agreement.issueResolution || '—'}</dd></div>
        <div><dt className="text-ink/70">Homeowner accepted</dt><dd>{dateOf(agreement.homeownerAcceptedAt)}</dd></div>
        <div><dt className="text-ink/70">Contractor accepted</dt><dd>{dateOf(agreement.contractorAcceptedAt)}</dd></div>
      </dl>
      {agreement.contractorDetails?.phone ? (
        <AgreementWhatsApp
          details={agreement.contractorDetails}
          role="contractor"
          version={agreement.version}
        />
      ) : null}
      <details className="rounded-sm border border-line bg-white p-4 text-xs">
        <summary className="cursor-pointer font-semibold">Scope, quotation and stage snapshots</summary>
        <pre className="mt-3 max-h-80 overflow-auto rounded bg-limestone/60 p-3 text-[11px]">{JSON.stringify({
          scope: agreement.scopeSnapshot,
          quote: agreement.quoteSnapshot,
          package: agreement.packageSnapshot,
          stages: agreement.stageSnapshot,
          homeowner: agreement.homeownerDetails,
          contractor: agreement.contractorDetails,
        }, null, 2)}</pre>
      </details>
      {accepted ? (
        <p className="rounded-sm bg-forest/10 px-4 py-3 text-sm text-forest">
          Accepted agreements are immutable. Any change must be recorded as a new version accepted by both parties.
        </p>
      ) : null}
      <div className="space-y-3 border-t border-line pt-4">
        <div className="flex flex-wrap gap-3">
          <button className="cc-btn-primary" disabled={busy || !['draft', 'awaiting_homeowner'].includes(agreement.status)} onClick={onAccept} type="button">
            {['draft', 'awaiting_homeowner'].includes(agreement.status) ? 'Accept agreement' : 'Awaiting the other party'}
          </button>
          <button className="cc-btn-ghost" disabled={busy || agreement.status === 'cancelled' || agreement.status === 'accepted'} onClick={() => onActionChange({ ...action, mode: 'cancel' })} type="button">Cancel agreement</button>
          <button className="cc-btn-ghost" disabled={busy || agreement.status === 'cancelled'} onClick={() => onActionChange({ ...action, mode: 'amend' })} type="button">Propose amendment</button>
        </div>
        {action?.mode === 'cancel' ? (
          <div className="space-y-2 rounded-sm border border-line bg-white p-3">
            <Field label="Reason"><textarea className="cc-input text-xs" rows="2" value={action.reason} onChange={(e) => onActionChange({ ...action, reason: e.target.value })} /></Field>
            <button className="cc-btn-ghost" disabled={busy || !action.reason.trim()} onClick={onCancel} type="button">Confirm cancellation</button>
          </div>
        ) : null}
        {action?.mode === 'amend' ? (
          <div className="space-y-3 rounded-sm border border-line bg-white p-3">
            <Field label="Reason for amendment"><input className="cc-input text-xs" value={action.reason} onChange={(e) => onActionChange({ ...action, reason: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Revised timeline"><input className="cc-input text-xs" value={action.timeline} onChange={(e) => onActionChange({ ...action, timeline: e.target.value })} /></Field>
              <Field label="Revised warranty"><input className="cc-input text-xs" value={action.warranty} onChange={(e) => onActionChange({ ...action, warranty: e.target.value })} /></Field>
            </div>
            <button className="cc-btn-primary" disabled={busy || !action.reason.trim()} onClick={onAmend} type="button">Create new version</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function AccountPanel({ session }) {
  return (
    <section className="mt-8 max-w-xl rounded-sm border border-line bg-white p-6">
      <h2 className="font-display text-xl">Account</h2>
      <dl className="mt-4 grid gap-4 text-sm">
        <div><dt className="text-ink/70">Name</dt><dd>{session.name || '—'}</dd></div>
        <div><dt className="text-ink/70">Email</dt><dd>{session.email || '—'}</dd></div>
        <div><dt className="text-ink/70">Phone</dt><dd>{session.phone || '—'}</dd></div>
        <div><dt className="text-ink/70">Role</dt><dd>Homeowner</dd></div>
      </dl>
      <p className="mt-4 text-xs text-ink/70">Your phone number is only shown to you and platform administrators.</p>
      <div className="mt-6">
        <ChangePasswordPanel />
      </div>
    </section>
  );
}

export function HomeownerConsole({ session, logout }) {
  const [tab, setTab] = useState('dashboard');
  const [workspaceProjectId, setWorkspaceProjectId] = useState('');
  const summary = useResource(useCallback(() => api('/homeowner/dashboard'), []));

  const [briefs, setBriefs] = useState([]);
  const [selectedBriefId, setSelectedBriefId] = useState('');
  const [brief, setBrief] = useState(null);
  const [scopes, setScopes] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [agreements, setAgreements] = useState([]);
  const [selectedAgreementId, setSelectedAgreementId] = useState('');
  const [clarification, setClarification] = useState(null);
  const [decision, setDecision] = useState(null);
  const [agreementAction, setAgreementAction] = useState({ mode: '', reason: '', timeline: '', warranty: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const loadBriefs = useCallback(async () => {
    try {
      const data = await api('/homeowner/briefs');
      setBriefs(data.briefs || []);
      return data.briefs || [];
    } catch (err) {
      setError(err.message);
      return [];
    }
  }, []);

  const loadAgreements = useCallback(async () => {
    try {
      const data = await api('/homeowner/agreements');
      setAgreements(data.agreements || []);
      return data.agreements || [];
    } catch (err) {
      setError(err.message);
      return [];
    }
  }, []);

  const loadBriefData = useCallback(async (briefId) => {
    if (!briefId) {
      setBrief(null);
      setScopes([]);
      setPhotos([]);
      setQuotes([]);
      return;
    }
    try {
      const [one, scopeData, photoData, quoteData] = await Promise.all([
        api(`/homeowner/briefs/${briefId}`),
        api(`/homeowner/briefs/${briefId}/scopes`),
        api(`/homeowner/briefs/${briefId}/photos`),
        api(`/homeowner/briefs/${briefId}/quotes`),
      ]);
      setBrief(one.brief);
      setScopes(scopeData.scopes || []);
      setPhotos(photoData.photos || []);
      setQuotes(quoteData.quotes || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadBriefs();
    loadAgreements();
  }, [loadBriefs, loadAgreements]);

  useEffect(() => {
    if (!selectedBriefId && briefs.length) setSelectedBriefId(briefs[0].id);
    if (selectedBriefId && !briefs.some((item) => item.id === selectedBriefId)) setSelectedBriefId(briefs[0]?.id || '');
  }, [briefs, selectedBriefId]);

  useEffect(() => {
    loadBriefData(selectedBriefId);
  }, [selectedBriefId, loadBriefData]);

  const selectedAgreement = useMemo(
    () => agreements.find((item) => item.id === selectedAgreementId) || agreements[0] || null,
    [agreements, selectedAgreementId]
  );

  function navigate(destination, options = {}) {
    const target = typeof destination === 'string' && destination.startsWith('/homeowner/')
      ? destination.slice('/homeowner/'.length).split('/')[0]
      : destination;
    const aliases = { projects: 'projectsWorkspace', support: 'support', quote: 'quotes', messages: 'messages' };
    setTab(aliases[target] || target);
    if (options.projectId) setWorkspaceProjectId(options.projectId);
  }

  async function run(task, successMessage) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await task();
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function createBrief(payload, files) {
    const created = await run(async () => {
      const result = await apiJson('/homeowner/briefs', 'POST', payload);
      for (const file of files) {
        const formData = new FormData();
        formData.append('photo', file);
        formData.append('caption', file.name);
        await api(`/homeowner/briefs/${result.brief.id}/photos`, { method: 'POST', body: formData });
      }
      await loadBriefs();
      setSelectedBriefId(result.brief.id);
      setTab('briefs');
      return result;
    }, payload.saveAsDraft ? 'Draft saved.' : 'Brief submitted for scope review.');
    return created;
  }

  async function submitBrief() {
    await run(async () => {
      await apiJson(`/homeowner/briefs/${selectedBriefId}/submit`, 'POST', {});
      await loadBriefs();
      await loadBriefData(selectedBriefId);
    }, 'Brief submitted.');
  }

  async function closeBrief() {
    const closed = await run(async () => {
      try {
        await apiJson(`/homeowner/briefs/${selectedBriefId}/close`, 'POST', {});
      } catch (err) {
        if (!/confirm/i.test(err.message)) throw err;
        if (!window.confirm(`${err.message}\n\nClose the brief anyway?`)) return false;
        await apiJson(`/homeowner/briefs/${selectedBriefId}/close`, 'POST', { confirm: true });
      }
      await loadBriefs();
      await loadBriefData(selectedBriefId);
      return true;
    });
    if (closed) setNotice('Brief closed.');
  }

  function beginClarification(quoteId) {
    setClarification((current) => current?.quoteId === quoteId ? null : { quoteId, message: '' });
  }

  async function sendClarification(quoteId) {
    if (!clarification?.message.trim()) return;
    await run(async () => {
      await apiJson(`/homeowner/quotes/${quoteId}/clarifications`, 'POST', { message: clarification.message });
      setClarification(null);
      await loadBriefData(selectedBriefId);
    }, 'Clarification request recorded.');
  }

  function beginDecision(type, quoteId) {
    setDecision({ type, quoteId, reason: '' });
  }

  async function decideQuote() {
    if (!decision) return;
    await run(async () => {
      const path = decision.type === 'select' ? 'select' : 'reject';
      await apiJson(`/homeowner/quotes/${decision.quoteId}/${path}`, 'POST', { reason: decision.reason });
      setDecision(null);
      await Promise.all([loadBriefs(), loadAgreements(), loadBriefData(selectedBriefId)]);
    }, decision.type === 'select' ? 'Quotation selected. Review the generated agreement.' : 'Quotation declined.');
  }

  async function acceptAgreement() {
    await run(async () => {
      const result = await apiJson(`/homeowner/agreements/${selectedAgreement.id}/accept`, 'POST', {});
      setSelectedAgreementId(result.agreement.id);
      await loadAgreements();
    }, 'Agreement accepted. It is now awaiting contractor acceptance.');
  }

  async function cancelAgreement() {
    await run(async () => {
      await apiJson(`/homeowner/agreements/${selectedAgreement.id}/cancel`, 'POST', { action: 'cancel', reason: agreementAction.reason });
      setAgreementAction({ mode: '', reason: '', timeline: '', warranty: '' });
      await loadAgreements();
    }, 'Agreement cancelled.');
  }

  async function amendAgreement() {
    await run(async () => {
      const payload = { reason: agreementAction.reason };
      if (agreementAction.timeline) payload.timeline = agreementAction.timeline;
      if (agreementAction.warranty) payload.warranty = agreementAction.warranty;
      const result = await apiJson(`/homeowner/agreements/${selectedAgreement.id}/amend`, 'POST', payload);
      setSelectedAgreementId(result.agreement.id);
      setAgreementAction({ mode: '', reason: '', timeline: '', warranty: '' });
      await loadAgreements();
    }, 'New agreement version created. Both parties must accept it.');
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Continuous Craft</p>
          <h1 className="mt-2 font-display text-4xl text-ink">Homeowner</h1>
          <p className="mt-1 text-sm text-ink/70">{session.email} · Milestone payments are paid to Continuous Craft and released by admin record.</p>
        </div>
        <button className="cc-btn-ghost" onClick={logout} type="button">Sign out</button>
      </header>
      <Tabs
        tab={tab}
        setTab={setTab}
        tabs={[
          { key: 'dashboard', label: 'Dashboard' },
          { key: 'projectsWorkspace', label: 'My projects' },
          { key: 'saved', label: 'Saved contractors' },
          { key: 'messages', label: 'Messages' },
          {
            key: 'notifications',
            label: `Notifications${countOf(summary.data?.unreadNotifications) ? ` (${countOf(summary.data?.unreadNotifications)})` : ''}`,
          },
          { key: 'payments', label: 'Payments & fees' },
          { key: 'reviews', label: 'Reviews' },
          { key: 'support', label: 'Support' },
          { key: 'new', label: 'New brief' },
          { key: 'briefs', label: `My briefs (${briefs.length})` },
          { key: 'quotes', label: `Quotes (${quotes.length})` },
          { key: 'agreements', label: `Agreements (${agreements.length})` },
          { key: 'projects', label: 'Projects' },
          { key: 'account', label: 'Account' },
        ]}
      />
      <Notice error={error} notice={notice} />

      {tab === 'dashboard' ? (
        <HomeownerDashboard
          session={session}
          summary={summary.data}
          loading={summary.loading}
          error={summary.error}
          onReload={summary.reload}
          onNavigate={navigate}
        />
      ) : null}
      {tab === 'account' ? <AccountPanel session={session} /> : null}
      {tab === 'projectsWorkspace' ? <ProjectWorkspace projectId={workspaceProjectId} onSelectProject={setWorkspaceProjectId} /> : null}
      {tab === 'saved' ? <SavedContractorsPanel /> : null}
      {tab === 'messages' ? <MessagesPanel /> : null}
      {tab === 'notifications' ? <NotificationsPanel onNavigate={navigate} /> : null}
      {tab === 'payments' ? <PaymentsFeesPanel /> : null}
      {tab === 'reviews' ? <ReviewsPanel /> : null}
      {tab === 'support' ? <SupportPanel onNavigate={navigate} /> : null}

      {tab === 'new' ? (
        <section className="cc-card mt-8 p-6"><BriefForm onSubmit={createBrief} busy={busy} /></section>
      ) : null}

      {tab === 'briefs' ? (
        <div className="mt-8 grid gap-8 lg:grid-cols-[300px_1fr]">
          <aside className="cc-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl">My briefs</h2>
              <button className="text-xs font-semibold text-forest" onClick={() => setTab('new')} type="button">New</button>
            </div>
            {briefs.length === 0 ? (
              <div className="mt-4"><EmptyState>No briefs yet</EmptyState></div>
            ) : (
              <ul className="mt-4 space-y-2">
                {briefs.map((item) => (
                  <li key={item.id}>
                    <button
                      className={`w-full rounded-sm border px-3 py-3 text-left ${selectedBriefId === item.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`}
                      onClick={() => setSelectedBriefId(item.id)}
                      type="button"
                    >
                      <span className="block text-sm font-semibold">{item.title || 'Untitled brief'}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70"><StatusBadge status={item.status} /> v{item.scopeVersion || '—'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <section className="cc-card p-6">
            <BriefDetail
              brief={brief}
              scopes={scopes}
              photos={photos}
              busy={busy}
              onScope={() => document.getElementById('scope-versions')?.scrollIntoView({ behavior: 'smooth' })}
              onQuotes={() => setTab('quotes')}
              onSubmit={submitBrief}
              onClose={closeBrief}
            />
          </section>
        </div>
      ) : null}

      {tab === 'quotes' ? (
        <section className="cc-card mt-8 space-y-6 p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl">Compare quotations</h2>
              <p className="mt-1 text-xs text-ink/70">Only approved quotations for one brief are shown. No rankings or invented performance scores.</p>
            </div>
            <select aria-label="Brief for quotation comparison" className="cc-input max-w-xs" value={selectedBriefId} onChange={(e) => setSelectedBriefId(e.target.value)}>
              <option value="">Select a brief</option>
              {briefs.map((item) => <option key={item.id} value={item.id}>{item.title || 'Untitled brief'}</option>)}
            </select>
          </div>
          <QuoteTable
            quotes={quotes}
            brief={brief}
            clarification={clarification}
            onClarify={beginClarification}
            onClarifyMessage={(message) => setClarification((current) => ({ ...current, message }))}
            onSelect={(quoteId) => beginDecision('select', quoteId)}
            onDecline={(quoteId) => beginDecision('reject', quoteId)}
            busy={busy}
          />
          {decision ? (
            <div className="space-y-2 rounded-sm border border-line bg-white p-4">
              <p className="text-sm font-semibold">{decision.type === 'select' ? 'Select quotation' : 'Decline quotation'}</p>
              <Field label="Reason"><textarea className="cc-input text-xs" rows="2" value={decision.reason} onChange={(e) => setDecision({ ...decision, reason: e.target.value })} /></Field>
              <div className="flex gap-2">
                <button className="cc-btn-primary" disabled={busy} onClick={decideQuote} type="button">Confirm</button>
                <button className="cc-btn-ghost" disabled={busy} onClick={() => setDecision(null)} type="button">Cancel</button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'agreements' ? (
        <div className="mt-8 grid gap-8 lg:grid-cols-[300px_1fr]">
          <aside className="cc-card p-4">
            <h2 className="font-display text-xl">Agreements</h2>
            {agreements.length === 0 ? (
              <div className="mt-4"><EmptyState>No agreements yet. Select a quotation first.</EmptyState></div>
            ) : (
              <ul className="mt-4 space-y-2">
                {agreements.map((item) => (
                  <li key={item.id}>
                    <button
                      className={`w-full rounded-sm border px-3 py-3 text-left ${selectedAgreement?.id === item.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`}
                      onClick={() => { setSelectedAgreementId(item.id); setAgreementAction({ mode: '', reason: '', timeline: '', warranty: '' }); }}
                      type="button"
                    >
                      <span className="block text-sm font-semibold">Version {item.version}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70"><StatusBadge status={item.status} /> {money(item.agreedAmount)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <section className="cc-card p-6">
            <AgreementDetail
              agreement={selectedAgreement}
              action={agreementAction}
              onActionChange={setAgreementAction}
              onAccept={acceptAgreement}
              onCancel={cancelAgreement}
              onAmend={amendAgreement}
              busy={busy}
            />
          </section>
        </div>
      ) : null}

      {tab === 'projects' ? <HomeownerProjects /> : null}
    </main>
  );
}

export default function HomeownerApp() {
  const [session, setSession] = useState(undefined);

  const checkSession = useCallback(async () => {
    try {
      const me = await api('/auth/me');
      setSession(me.role === 'homeowner' ? me : null);
    } catch {
      setSession(null);
    }
  }, []);

  useEffect(() => { checkSession(); }, [checkSession]);

  useEffect(() => {
    window.addEventListener(PASSWORD_CHANGE_EVENT, checkSession);
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, checkSession);
  }, [checkSession]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setSession(null);
  }

  if (session === undefined) return <main className="p-10 text-sm text-ink/70">Loading…</main>;
  if (!session) return <Auth onLogin={checkSession} />;
  if (session.mustChangePassword) {
    return <ChangePasswordScreen session={session} onChanged={checkSession} logout={logout} />;
  }
  return <HomeownerConsole session={session} logout={logout} />;
}
