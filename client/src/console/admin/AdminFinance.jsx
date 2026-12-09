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

export default function AdminFinance() {
  const [upiRef, setUpiRef] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [payerRole, setPayerRole] = useState('all');
  const [feeStatus, setFeeStatus] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [corrections, setCorrections] = useState({});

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

  async function correct(event, fee) {
    event.preventDefault();
    const form = corrections[fee.id] || { amount: String(fee.amount ?? ''), reason: '' };
    if (!form.reason.trim()) {
      setError('A correction reason is required.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiJson(`/admin/fees/${fee.id}/correct`, 'POST', { amount: Number(form.amount), reason: form.reason.trim() });
      setNotice('Fee correction appended. The original record is unchanged.');
      setCorrections((current) => ({ ...current, [fee.id]: { ...form, reason: '' } }));
      fees.reload();
    } catch (err) {
      setError(err.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <div className="cc-fee-notice">
        <p className="font-semibold">Recording distinctions</p>
        <p className="mt-1 text-xs text-ink/70">
          Proposed fees come from each accepted agreement snapshot (rates may differ by agreement, including 0% where applicable)
          and are not due amounts. Recorded fees are ledger entries from the accepted snapshot. Confirmed-collected fees require a
          contractor confirmation record. Payment records are direct UPI references; Continuous Craft does not handle money (no escrow).
        </p>
      </div>

      <Panel title="Payment records" description="Search by UPI reference and status. Confirmation comes from the contractor record, never inferred here." loading={payments.loading} error={payments.error} empty={paymentRows.length === 0} emptyMessage="No payment records match these filters.">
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
                    <td>
                      {payment?.confirmation
                        ? `${text(pick(payment.confirmation, ['status'], 'recorded'))}${payment.confirmation.note ? ` · ${text(payment.confirmation.note)}` : ''}`
                        : 'Not confirmed by contractor'}
                    </td>
                    <td>{dateOf(pick(payment, ['createdAt'], null), true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {paymentRows.length ? (
          <p className="cc-note mt-4">Payments are append-only references; corrections are additional records, not edits to the original.</p>
        ) : null}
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
                    <p className="font-semibold">{text(pick(fee, ['payerRole'], 'Fee'))} · {money(pick(fee, ['amount'], null))}</p>
                    <Badge status={pick(fee, ['status'], '')} />
                  </div>
                  <p className="mt-1 text-xs text-ink/70">
                    Rate {text(pick(fee, ['rate'], '—'))} · project {shortId(pick(fee, ['projectId'], '—'))} · {dateOf(pick(fee, ['createdAt'], null), true)}
                  </p>
                  {fee?.correctsId ? <p className="mt-1 text-xs text-brass">Correction of fee {shortId(fee.correctsId)}</p> : null}
                  {fee?.projectSnapshot ? (
                    <details className="cc-details">
                      <summary>Per-project snapshot</summary>
                      <pre>{JSON.stringify(fee.projectSnapshot, null, 2)}</pre>
                    </details>
                  ) : null}
                  <form className="cc-toolbar" onSubmit={(event) => correct(event, fee)}>
                    <Field label="Corrected amount">
                      <input aria-label={`Corrected amount for fee ${shortId(fee.id)}`} className="cc-input" min="0" step="0.01" type="number" value={form.amount}
                        onChange={(event) => setCorrections((current) => ({ ...current, [fee.id]: { ...form, amount: event.target.value } }))} />
                    </Field>
                    <Field label="Reason">
                      <input aria-label={`Correction reason for fee ${shortId(fee.id)}`} className="cc-input" value={form.reason}
                        onChange={(event) => setCorrections((current) => ({ ...current, [fee.id]: { ...form, reason: event.target.value } }))} />
                    </Field>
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
