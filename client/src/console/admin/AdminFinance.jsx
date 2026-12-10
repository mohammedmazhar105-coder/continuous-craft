import { useCallback, useState } from 'react';
import { api, apiJson } from '../../api.js';
import {
  Badge,
  Field,
  Notice,
  Panel,
  asList,
  dateOf,
  money,
  pick,
  shortId,
  text,
  useResource,
} from '../../shared/DashboardUI.jsx';
import { PAYMENT_WORDING, milestoneStatusLabel } from '../../shared/paymentWording.js';

const emptyFund = { amount: '', reference: '', note: '' };
const emptyRelease = { amount: '', reference: '', note: '' };
const emptyRefund = { amount: '', reference: '', note: '' };
const emptyDecision = { decision: 'approve', reason: '', completedWorkValue: '', reference: '', note: '' };

export default function AdminFinance() {
  const [upiRef, setUpiRef] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [payerRole, setPayerRole] = useState('all');
  const [feeStatus, setFeeStatus] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [corrections, setCorrections] = useState({});
  const [forms, setForms] = useState({});
  const [preview, setPreview] = useState(null);
  const [ledgerFilters, setLedgerFilters] = useState({ projectId: '', milestoneId: '', from: '', to: '' });
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [ledgerBusy, setLedgerBusy] = useState(false);

  const queues = useResource(useCallback(() => api('/admin/payments/queues'), []));
  const payments = useResource(useCallback(async () => {
    const params = new URLSearchParams();
    if (upiRef.trim()) params.set('upiRef', upiRef.trim());
    if (paymentStatus !== 'all') params.set('status', paymentStatus);
    const query = params.toString();
    return api(`/admin/payments${query ? `?${query}` : ''}`);
  }, [upiRef, paymentStatus]));
  const fees = useResource(useCallback(async () => {
    const params = new URLSearchParams();
    if (payerRole !== 'all') params.set('payerRole', payerRole);
    if (feeStatus !== 'all') params.set('status', feeStatus);
    const query = params.toString();
    return api(`/admin/fees${query ? `?${query}` : ''}`);
  }, [payerRole, feeStatus]));

  const paymentRows = asList(payments.data?.payments || payments.data?.items || payments.data);
  const feeRows = asList(fees.data?.fees || fees.data?.items || fees.data);
  const q = queues.data || {};
  const settlementGroups = Object.values(
    asList(q.settlements).reduce((groups, row) => {
      if (!row?.projectId) return groups;
      if (!groups[row.projectId]) {
        groups[row.projectId] = {
          projectId: row.projectId,
          homeownerName: row.homeownerName,
          contractorName: row.contractorName,
          rows: [],
        };
      }
      groups[row.projectId].rows.push(row);
      return groups;
    }, {})
  );

  function formFor(key, defaults) {
    return forms[key] || defaults;
  }
  function setForm(key, value) {
    setForms((current) => ({ ...current, [key]: value }));
  }

  async function run(action, success) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await action();
      setNotice(success);
      await Promise.all([queues.reload(), payments.reload(), fees.reload()]);
      return result;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function correct(event, fee) {
    event.preventDefault();
    const form = corrections[fee.id] || { amount: String(fee.amount ?? ''), reason: '' };
    if (!form.reason.trim()) { setError('A correction reason is required.'); return; }
    const ok = await run(() => apiJson(`/admin/fees/${fee.id}/correct`, 'POST', { amount: Number(form.amount), reason: form.reason.trim() }), 'Fee correction appended. The original record is unchanged.');
    if (ok) setCorrections((current) => ({ ...current, [fee.id]: { ...form, reason: '' } }));
  }

  async function fund(event, row) {
    event.preventDefault();
    const form = formFor(`fund:${row.milestoneId}`, { ...emptyFund, amount: String(row.amount ?? '') });
    await run(() => apiJson(`/admin/milestones/${row.milestoneId}/fund`, 'POST', { amount: Number(form.amount), reference: form.reference.trim(), note: form.note.trim() }), `${PAYMENT_WORDING.paidToCraft} recorded for ${row.title}.`);
  }
  async function release(event, row) {
    event.preventDefault();
    const form = formFor(`release:${row.milestoneId}`, { ...emptyRelease, amount: String((Number(row.amount) * (1 - Number(row.contractorFeeRate || 0))).toFixed(2)) });
    await run(() => apiJson(`/admin/milestones/${row.milestoneId}/release`, 'POST', { amount: Number(form.amount), reference: form.reference.trim(), note: form.note.trim() }), `${PAYMENT_WORDING.releasedToContractor} recorded for ${row.title}.`);
  }
  async function refund(event, row) {
    event.preventDefault();
    const form = formFor(`refund:${row.milestoneId}`, { ...emptyRefund, amount: String(row.amount ?? '') });
    await run(() => apiJson(`/admin/milestones/${row.milestoneId}/refund`, 'POST', { amount: Number(form.amount), reference: form.reference.trim(), note: form.note.trim() }), `${PAYMENT_WORDING.refundedToHomeowner} recorded for ${row.title}.`);
  }
  async function decide(event, row) {
    event.preventDefault();
    const form = formFor(`decision:${row.milestoneId}`, emptyDecision);
    const payload = { decision: form.decision, reason: form.reason.trim(), reference: form.reference.trim(), note: form.note.trim() };
    if (form.decision === 'partial') payload.completedWorkValue = Number(form.completedWorkValue);
    await run(() => apiJson(`/admin/milestones/${row.milestoneId}/decision`, 'POST', payload), `Decision recorded for ${row.title}.`);
  }
  async function previewCancellation(event, rows) {
    event.preventDefault();
    const projectId = rows[0]?.projectId;
    if (!projectId) return;
    const milestones = rows.map((row) => {
      const form = formFor(`cancel:${row.projectId}:${row.milestoneId}`, { completedWorkValue: '0' });
      return { milestoneId: row.milestoneId, completedWorkValue: Number(form.completedWorkValue) };
    });
    const result = await run(() => apiJson(`/admin/projects/${projectId}/cancellation/preview`, 'POST', { milestones }), 'Cancellation preview calculated. Review before saving.');
    if (result) setPreview({ ...result, projectId });
  }
  async function settleCancellation(event) {
    event.preventDefault();
    if (!preview?.projectId) return;
    const form = formFor(`cancel-project:${preview.projectId}`, { reference: '', reason: '', note: '' });
    const milestones = asList(preview.rows).map((row) => {
      const rowForm = formFor(`cancel:${preview.projectId}:${row.milestoneId}`, { completedWorkValue: '0' });
      return { milestoneId: row.milestoneId, completedWorkValue: Number(rowForm.completedWorkValue) };
    });
    await run(() => apiJson(`/admin/projects/${preview.projectId}/cancellation/settle`, 'POST', { reason: form.reason.trim(), reference: form.reference.trim(), note: form.note.trim(), milestones }), 'Cancellation settlement recorded.');
    setPreview(null);
  }

  function QueueTable({ title, description, rows, renderActions, emptyMessage }) {
    return (
      <Panel title={title} description={description} loading={queues.loading} error={queues.error} empty={rows.length === 0} emptyMessage={emptyMessage}>
        {rows.length === 0 ? null : (
          <ul className="mt-4 space-y-3">
            {rows.map((row) => (
              <li className="cc-record" key={row.milestoneId}>
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-semibold">{text(row.title)} <span className="text-xs text-ink/60">(Stage {row.sequence})</span></p>
                  <Badge status={row.status}>{milestoneStatusLabel(row.status)}</Badge>
                </div>
                <p className="mt-1 text-xs text-ink/70">Project {shortId(row.projectId)} · {text(row.homeownerName)} · {text(row.contractorName)} · Amount {money(row.amount)} · {dateOf(row.updatedAt, true)}</p>
                {row.approvalDueAt ? <p className="mt-1 text-xs text-ink/70">Approval due: {dateOf(row.approvalDueAt, true)}</p> : null}
                {renderActions ? renderActions(row) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );
  }

  function ledgerQuery() {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(ledgerFilters)) {
      if (String(value || '').trim()) params.set(key, String(value).trim());
    }
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }

  async function loadLedger() {
    setLedgerBusy(true);
    setError('');
    try {
      const data = await api(`/admin/ledger${ledgerQuery()}`);
      setLedgerEntries(asList(data.entries));
    } catch (err) {
      setError(err.message);
    } finally {
      setLedgerBusy(false);
    }
  }

  async function exportLedger() {
    setLedgerBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/ledger/export${ledgerQuery()}`, { credentials: 'include' });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Export failed.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'payment-ledger-export.csv';
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setLedgerBusy(false);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <div className="cc-fee-notice">
        <p className="font-semibold">{PAYMENT_WORDING.paidToCraft} / {PAYMENT_WORDING.releasedToContractor} / {PAYMENT_WORDING.refundedToHomeowner}</p>
        <p className="mt-1 text-xs text-ink/70">{PAYMENT_WORDING.paidToCraftHelp} {PAYMENT_WORDING.releasedToContractorHelp} {PAYMENT_WORDING.refundedToHomeownerHelp} {PAYMENT_WORDING.noAutoRelease}</p>
      </div>

      <QueueTable title="Awaiting payment confirmation" description="Confirm the next unpaid milestone only after money is received by Continuous Craft." rows={asList(q.awaitingFunding)} emptyMessage="No milestones are awaiting funding confirmation." renderActions={(row) => {
        const key = `fund:${row.milestoneId}`; const form = formFor(key, { ...emptyFund, amount: String(row.amount ?? '') });
        return (
          <form className="cc-toolbar mt-3" onSubmit={(e) => fund(e, row)}>
            <Field label="Amount received"><input aria-label={`Fund amount ${row.milestoneId}`} className="cc-input" type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm(key, { ...form, amount: e.target.value })} /></Field>
            <Field label="Reference"><input aria-label={`Fund reference ${row.milestoneId}`} className="cc-input" value={form.reference} onChange={(e) => setForm(key, { ...form, reference: e.target.value })} /></Field>
            <Field label="Note"><input aria-label={`Fund note ${row.milestoneId}`} className="cc-input" value={form.note} onChange={(e) => setForm(key, { ...form, note: e.target.value })} /></Field>
            <button className="cc-btn-primary" disabled={busy} type="submit">Confirm paid to Continuous Craft</button>
          </form>
        );
      }} />

      <QueueTable title="Needs staff review" description="These milestones passed the 3-day approval window or need an admin decision." rows={asList(q.needsStaffReview)} emptyMessage="No milestones need staff review." renderActions={(row) => {
        const key = `decision:${row.milestoneId}`; const form = formFor(key, emptyDecision);
        return (
          <form className="mt-3 space-y-3" onSubmit={(e) => decide(e, row)}>
            <div className="cc-toolbar">
              <Field label="Decision"><select aria-label={`Decision ${row.milestoneId}`} className="cc-input" value={form.decision} onChange={(e) => setForm(key, { ...form, decision: e.target.value })}><option value="approve">Approve</option><option value="redo">Redo</option><option value="partial">Partial settlement</option></select></Field>
              {form.decision === 'partial' ? <Field label="Completed-work value"><input aria-label={`Completed work ${row.milestoneId}`} className="cc-input" type="number" min="0" step="0.01" value={form.completedWorkValue} onChange={(e) => setForm(key, { ...form, completedWorkValue: e.target.value })} /></Field> : null}
              <Field label="Reference"><input aria-label={`Decision reference ${row.milestoneId}`} className="cc-input" value={form.reference} onChange={(e) => setForm(key, { ...form, reference: e.target.value })} /></Field>
            </div>
            <Field label="Reason (measured against written scope and reference photos)"><textarea aria-label={`Decision reason ${row.milestoneId}`} className="cc-input" rows="2" value={form.reason} onChange={(e) => setForm(key, { ...form, reason: e.target.value })} /></Field>
            <Field label="Note"><input aria-label={`Decision note ${row.milestoneId}`} className="cc-input" value={form.note} onChange={(e) => setForm(key, { ...form, note: e.target.value })} /></Field>
            <button className="cc-btn-primary" disabled={busy} type="submit">Record decision</button>
          </form>
        );
      }} />

      <QueueTable title="Disputed milestones" description="Disputed milestones are frozen. Record an admin decision with reason." rows={asList(q.disputed)} emptyMessage="No disputed milestones." renderActions={(row) => {
        const key = `decision:${row.milestoneId}`; const form = formFor(key, emptyDecision);
        return (
          <form className="mt-3 space-y-3" onSubmit={(e) => decide(e, row)}>
            <div className="cc-toolbar">
              <Field label="Decision"><select aria-label={`Dispute decision ${row.milestoneId}`} className="cc-input" value={form.decision} onChange={(e) => setForm(key, { ...form, decision: e.target.value })}><option value="approve">Approve</option><option value="redo">Redo</option><option value="partial">Partial settlement</option></select></Field>
              {form.decision === 'partial' ? <Field label="Completed-work value"><input aria-label={`Dispute completed work ${row.milestoneId}`} className="cc-input" type="number" min="0" step="0.01" value={form.completedWorkValue} onChange={(e) => setForm(key, { ...form, completedWorkValue: e.target.value })} /></Field> : null}
              <Field label="Reference"><input aria-label={`Dispute reference ${row.milestoneId}`} className="cc-input" value={form.reference} onChange={(e) => setForm(key, { ...form, reference: e.target.value })} /></Field>
            </div>
            <Field label="Reason (measured against written scope and reference photos)"><textarea aria-label={`Dispute reason ${row.milestoneId}`} className="cc-input" rows="2" value={form.reason} onChange={(e) => setForm(key, { ...form, reason: e.target.value })} /></Field>
            <button className="cc-btn-primary" disabled={busy} type="submit">Record dispute decision</button>
          </form>
        );
      }} />

      <QueueTable title="Release / refund queue" description="Approved milestones can be released to the contractor after the contractor fee is applied." rows={asList(q.releases)} emptyMessage="No milestones are ready for release." renderActions={(row) => {
        const rKey = `release:${row.milestoneId}`; const rfKey = `refund:${row.milestoneId}`;
        const releaseForm = formFor(rKey, { ...emptyRelease, amount: String((Number(row.amount) * (1 - Number(row.contractorFeeRate || 0))).toFixed(2)) });
        const refundForm = formFor(rfKey, { ...emptyRefund, amount: String(row.amount ?? '') });
        return (
          <div className="mt-3 space-y-3">
            {row.releaseHold ? <p className="cc-note">Release held while an issue is open.</p> : null}
            <form className="cc-toolbar" onSubmit={(e) => release(e, row)}>
              <Field label="Release amount (net to contractor)"><input aria-label={`Release amount ${row.milestoneId}`} className="cc-input" type="number" min="0" step="0.01" value={releaseForm.amount} onChange={(e) => setForm(rKey, { ...releaseForm, amount: e.target.value })} /></Field>
              <Field label="Reference"><input aria-label={`Release reference ${row.milestoneId}`} className="cc-input" value={releaseForm.reference} onChange={(e) => setForm(rKey, { ...releaseForm, reference: e.target.value })} /></Field>
              <Field label="Note"><input aria-label={`Release note ${row.milestoneId}`} className="cc-input" value={releaseForm.note} onChange={(e) => setForm(rKey, { ...releaseForm, note: e.target.value })} /></Field>
              <button className="cc-btn-primary" disabled={busy || row.releaseHold} type="submit">Record release</button>
            </form>
            <form className="cc-toolbar" onSubmit={(e) => refund(e, row)}>
              <Field label="Refund amount"><input aria-label={`Refund amount ${row.milestoneId}`} className="cc-input" type="number" min="0" step="0.01" value={refundForm.amount} onChange={(e) => setForm(rfKey, { ...refundForm, amount: e.target.value })} /></Field>
              <Field label="Reference"><input aria-label={`Refund reference ${row.milestoneId}`} className="cc-input" value={refundForm.reference} onChange={(e) => setForm(rfKey, { ...refundForm, reference: e.target.value })} /></Field>
              <button className="cc-btn-ghost" disabled={busy} type="submit">Record full refund</button>
            </form>
          </div>
        );
      }} />

      <Panel title="Cancellation settlement" description="Preview the completed-work split for every funded milestone in the project before saving. The app shows the refund and release amounts before recording." loading={queues.loading} error={queues.error} empty={settlementGroups.length === 0} emptyMessage="No funded milestones available for settlement.">
        {settlementGroups.length === 0 ? null : (
          <ul className="mt-4 space-y-3">
            {settlementGroups.map((group) => {
              const projectKey = `cancel-project:${group.projectId}`;
              const projectForm = formFor(projectKey, { reference: '', reason: '', note: '' });
              return (
                <li className="cc-record" key={`settle-${group.projectId}`}>
                  <p className="font-semibold">{text(group.contractorName || 'Project')} <span className="text-xs text-ink/60">({shortId(group.projectId)})</span></p>
                  <p className="mt-1 text-xs text-ink/70">Homeowner {text(group.homeownerName)} · {group.rows.length} funded milestone(s) to settle together.</p>
                  <form className="mt-3 space-y-3" onSubmit={(e) => previewCancellation(e, group.rows)}>
                    <ul className="space-y-2">
                      {group.rows.map((row) => {
                        const key = `cancel:${group.projectId}:${row.milestoneId}`;
                        const form = formFor(key, { completedWorkValue: '0' });
                        return (
                          <li className="rounded-sm border border-line p-3" key={`settle-row-${row.milestoneId}`}>
                            <p className="text-sm font-semibold">{text(row.title)}</p>
                            <p className="mt-1 text-xs text-ink/70">Funded amount {money(row.amount)} · {milestoneStatusLabel(row.status)}</p>
                            <Field label="Completed-work value"><input aria-label={`Completed work value ${row.milestoneId}`} className="cc-input" type="number" min="0" step="0.01" value={form.completedWorkValue} onChange={(e) => setForm(key, { ...form, completedWorkValue: e.target.value })} /></Field>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="cc-toolbar">
                      <Field label="Reference"><input aria-label={`Settlement reference ${group.projectId}`} className="cc-input" value={projectForm.reference} onChange={(e) => setForm(projectKey, { ...projectForm, reference: e.target.value })} /></Field>
                      <Field label="Reason"><input aria-label={`Settlement reason ${group.projectId}`} className="cc-input" value={projectForm.reason} onChange={(e) => setForm(projectKey, { ...projectForm, reason: e.target.value })} /></Field>
                    </div>
                    <div className="flex gap-2"><button className="cc-btn-ghost" disabled={busy} type="submit">Preview split</button></div>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
        {preview ? (
          <div className="mt-4 rounded-sm border border-line bg-amber-50 p-4 text-sm">
            <p className="font-semibold">Preview before saving</p>
            {asList(preview.rows).map((row) => (
              <p key={row.milestoneId} className="mt-2 text-xs text-ink/80">
                {row.title}: funded {money(row.funded)}, completed {money(row.completed)}, contractor fee {money(row.fee)}, {PAYMENT_WORDING.releasedToContractor.toLowerCase()} {money(row.contractorPayout)}, {PAYMENT_WORDING.refundedToHomeowner.toLowerCase()} {money(row.homeownerRefund)}.
              </p>
            ))}
            <p className="mt-2 text-xs text-ink/80">Totals: refund {money(preview.totals?.homeownerRefund)} · contractor {money(preview.totals?.contractorPayout)} · fee {money(preview.totals?.fee)}.</p>
            <button className="cc-btn-primary mt-3" disabled={busy} onClick={settleCancellation} type="button">Confirm and record settlement</button>
          </div>
        ) : null}
      </Panel>

      {/* Legacy records kept readable; new money events use the queues above. */}
      <Panel title="Payment records" description="Legacy direct-UPI records remain readable. New company-collected money events are recorded through the queues above." loading={payments.loading} error={payments.error} empty={paymentRows.length === 0} emptyMessage="No payment records match these filters.">
        <div className="cc-toolbar">
          <Field label="UPI reference">
            <input aria-label="UPI reference search" className="cc-input" type="search" value={upiRef} onChange={(event) => setUpiRef(event.target.value)} placeholder="UPI reference" />
          </Field>
          <Field label="Status">
            <select aria-label="Payment status filter" className="cc-input" value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="recorded">Recorded</option>
              <option value="confirmed">Confirmed</option>
              <option value="corrected">Corrected</option>
            </select>
          </Field>
        </div>
        {paymentRows.length === 0 ? null : (
          <div className="cc-table-wrap mt-4">
            <table className="cc-table">
              <thead><tr><th>Amount</th><th>UPI reference</th><th>Project</th><th>Homeowner record</th><th>Contractor confirmation</th><th>Recorded</th></tr></thead>
              <tbody>
                {paymentRows.map((payment, index) => (
                  <tr key={payment?.id || index}>
                    <td>{money(pick(payment, ['amount'], null))}</td>
                    <td>{text(pick(payment, ['upiRef', 'upiReference'], '—'))}</td>
                    <td>{shortId(pick(payment, ['projectId'], '—'))}</td>
                    <td><Badge status={pick(payment, ['status'], '')} /></td>
                    <td>{payment?.confirmation ? `${text(pick(payment.confirmation, ['status'], 'recorded'))}${payment.confirmation.note ? ` — ${text(payment.confirmation.note)}` : ''}` : 'Not confirmed by contractor'}</td>
                    <td>{dateOf(pick(payment, ['createdAt'], null), true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {paymentRows.length ? <p className="cc-note mt-4">Legacy payment rows are append-only records and remain readable.</p> : null}
      </Panel>

      <Panel title="Money timeline / export" description="Append-only money events in order. Filter by project, milestone or date range, then export a CSV record.">
        <div className="cc-toolbar">
          <Field label="Project ID"><input className="cc-input" value={ledgerFilters.projectId} onChange={(e) => setLedgerFilters({ ...ledgerFilters, projectId: e.target.value })} placeholder="Project id" /></Field>
          <Field label="Milestone ID"><input className="cc-input" value={ledgerFilters.milestoneId} onChange={(e) => setLedgerFilters({ ...ledgerFilters, milestoneId: e.target.value })} placeholder="Milestone id" /></Field>
          <Field label="From"><input className="cc-input" type="date" value={ledgerFilters.from} onChange={(e) => setLedgerFilters({ ...ledgerFilters, from: e.target.value })} /></Field>
          <Field label="To"><input className="cc-input" type="date" value={ledgerFilters.to} onChange={(e) => setLedgerFilters({ ...ledgerFilters, to: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="cc-btn-primary text-xs" disabled={ledgerBusy} onClick={loadLedger} type="button">{ledgerBusy ? 'Loading…' : 'Load timeline'}</button>
          <button className="cc-btn-ghost text-xs" disabled={ledgerBusy} onClick={exportLedger} type="button">Export CSV</button>
        </div>
        {ledgerEntries.length === 0 ? <div className="cc-empty mt-4">No money events loaded. Choose filters and load the timeline.</div> : (
          <div className="mt-4 overflow-x-auto">
            <table className="cc-table">
              <thead><tr><th>Date/time</th><th>Project</th><th>Milestone</th><th>Event</th><th>Amount</th><th>Recorded by</th><th>Reference</th><th>Note</th><th>Status after</th></tr></thead>
              <tbody>
                {ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{dateOf(entry.createdAt, true)}</td>
                    <td className="text-xs"><span className="block">{text(entry.projectTitle, 'Project')}</span><span className="text-ink/60">{shortId(entry.projectId)}</span></td>
                    <td className="text-xs"><span className="block">{text(entry.milestoneTitle, '—')}</span><span className="text-ink/60">{shortId(entry.milestoneId) || '—'}</span></td>
                    <td>{text(entry.type).replaceAll('_', ' ')}</td>
                    <td>{money(entry.amount)}</td>
                    <td className="text-xs">{text(entry.recordedBy?.name || entry.recordedBy?.email || entry.recordedById, '—')}</td>
                    <td className="text-xs">{text(entry.reference, '—')}</td>
                    <td className="text-xs">{text(entry.note, '—')}</td>
                    <td>{milestoneStatusLabel(entry.statusAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="cc-note mt-3">Money records are append-only. {PAYMENT_WORDING.noAutoRelease}</p>
      </Panel>

      <Panel title="Fee ledger" description="Append-only fee records with correction history and per-project snapshots." loading={fees.loading} error={fees.error} empty={feeRows.length === 0} emptyMessage="No fee records match these filters.">
        <div className="cc-toolbar">
          <Field label="Payer role">
            <select aria-label="Fee payer role filter" className="cc-input" value={payerRole} onChange={(event) => setPayerRole(event.target.value)}>
              <option value="all">All payers</option>
              <option value="homeowner">Homeowner</option>
              <option value="contractor">Contractor</option>
            </select>
          </Field>
          <Field label="Status">
            <select aria-label="Fee status filter" className="cc-input" value={feeStatus} onChange={(event) => setFeeStatus(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="proposed">Proposed</option>
              <option value="due">Due</option>
              <option value="recorded">Recorded</option>
              <option value="confirmed_collected">Confirmed collected</option>
              <option value="corrected">Corrected</option>
            </select>
          </Field>
        </div>
        {feeRows.length === 0 ? null : (
          <ul className="mt-4 space-y-3">
            {feeRows.map((fee, index) => {
              const form = corrections[fee.id] || { amount: String(fee.amount ?? ''), reason: '' };
              return (
                <li className="cc-record" key={fee?.id || index}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold">{text(pick(fee, ['payerRole'], 'Fee'))} — {money(pick(fee, ['amount'], null))}</p>
                    <Badge status={pick(fee, ['status'], '')} />
                  </div>
                  <p className="mt-1 text-xs text-ink/70">Rate {text(pick(fee, ['rate'], '—'))} · project {shortId(pick(fee, ['projectId'], '—'))} · {dateOf(pick(fee, ['createdAt'], null), true)}</p>
                  {fee?.correctsId ? <p className="mt-1 text-xs text-brass">Correction of fee {shortId(fee.correctsId)}</p> : null}
                  <form className="cc-toolbar" onSubmit={(event) => correct(event, fee)}>
                    <Field label="Corrected amount"><input aria-label={`Corrected amount for fee ${shortId(fee.id)}`} className="cc-input" min="0" step="0.01" type="number" value={form.amount} onChange={(event) => setCorrections((current) => ({ ...current, [fee.id]: { ...form, amount: event.target.value } }))} /></Field>
                    <Field label="Reason"><input aria-label={`Correction reason for fee ${shortId(fee.id)}`} className="cc-input" value={form.reason} onChange={(event) => setCorrections((current) => ({ ...current, [fee.id]: { ...form, reason: event.target.value } }))} /></Field>
                    <button className="cc-btn-ghost" disabled={busy} type="submit">Append correction</button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
