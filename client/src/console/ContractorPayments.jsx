import { useCallback, useState } from 'react';
import { api, apiJson } from '../api.js';
import {
  Badge,
  Field,
  Notice,
  Panel,
  ProposedFeesNotice,
  asList,
  dateOf,
  money,
  pick,
  shortId,
  text,
  useResource,
} from '../shared/DashboardUI.jsx';

export default function ContractorPayments() {
  const [filter, setFilter] = useState('all');
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const payments = useResource(useCallback(() => api('/contractor/payments'), []));
  const rows = asList(payments.data?.payments || payments.data);

  function confirmationStatus(payment) {
    return payment?.confirmation ? 'confirmed' : 'pending';
  }

  async function confirm(event, payment) {
    event.preventDefault();
    const id = pick(payment, ['id', 'paymentId'], null);
    if (!id) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiJson(`/contractor/payments/${id}/confirm`, 'POST', {
        note: (notes[id] || '').trim(),
      });
      setNotice(result?.created === false ? 'Confirmation already recorded; no duplicate was created.' : 'Payment reference confirmed. No funds were moved.');
      setNotes((current) => ({ ...current, [id]: '' }));
      payments.reload();
    } catch (err) {
      setError(err?.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  const visibleRows = rows.filter((payment) => filter === 'all' || confirmationStatus(payment) === filter);

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <ProposedFeesNotice />
      <Panel
        title="Direct UPI payment references"
        description="Acknowledge a reference recorded by the homeowner. This is an in-app confirmation only; Continuous Craft neither holds nor settles funds."
        loading={payments.loading}
        error={payments.error}
        empty={rows.length === 0}
        emptyMessage="No payment references have been recorded yet."
      >
        <div className="cc-toolbar">
          <label className="block">
            <span className="cc-label">Confirmation status</span>
            <select aria-label="Confirmation status filter" className="cc-input" value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="all">All payments</option>
              <option value="pending">Awaiting confirmation</option>
              <option value="confirmed">Confirmed</option>
            </select>
          </label>
        </div>
        {visibleRows.length === 0 ? (
          <div className="cc-empty mt-4">No payments match this filter.</div>
        ) : (
          <ul className="mt-4 space-y-3">
            {visibleRows.map((payment, index) => {
              const id = pick(payment, ['id', 'paymentId'], null);
              const short = shortId(id);
              const confirmed = confirmationStatus(payment) === 'confirmed';
              return (
                <li className="cc-record" key={id || index}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{money(pick(payment, ['amount'], null))}</p>
                      <p className="mt-0.5 text-xs text-ink/60">
                        {text(pick(payment, ['milestoneTitle', 'stage'], '—'))} · {shortId(pick(payment, ['projectId'], '—'))}
                      </p>
                    </div>
                    <Badge status={confirmationStatus(payment)}>{confirmed ? 'Confirmed' : 'Awaiting confirmation'}</Badge>
                  </div>
                  <dl className="cc-facts mt-3 text-xs">
                    <div><dt className="text-ink/50">UPI reference</dt><dd>{text(pick(payment, ['upiRef', 'upiReference'], '—'))}</dd></div>
                    <div><dt className="text-ink/50">Recorded</dt><dd>{dateOf(pick(payment, ['createdAt'], null), true)}</dd></div>
                    <div><dt className="text-ink/50">Payment status</dt><dd>{text(pick(payment, ['status'], '—'))}</dd></div>
                  </dl>
                  {confirmed ? (
                    <p className="mt-2 text-xs text-forest">
                      Confirmed{payment.confirmation?.note ? ` · ${text(payment.confirmation.note)}` : ''}
                    </p>
                  ) : (
                    <form className="cc-toolbar mt-3" onSubmit={(event) => confirm(event, payment)}>
                      <Field label={`Confirmation note for payment ${short}`} hint="Optional. Acknowledge that the reference matches; this does not move money.">
                        <input
                          aria-label={`Confirmation note for payment ${short}`}
                          className="cc-input"
                          maxLength={1000}
                          value={notes[id] || ''}
                          onChange={(event) => setNotes((current) => ({ ...current, [id]: event.target.value }))}
                        />
                      </Field>
                      <button aria-label={`Confirm payment ${short}`} className="cc-btn-primary" disabled={busy} type="submit">
                        Record confirmation
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <p className="cc-note">Fees are proposed business terms (5% homeowner / 10% contractor) subject to commercial and CA validation. There is no escrow and no automatic settlement.</p>
    </div>
  );
}
