import { useCallback, useState } from 'react';
import { api } from '../api.js';
import { Badge, Panel, ProposedFeesNotice, asList, dateOf, money, pick, shortId, text, useResource } from '../shared/DashboardUI.jsx';

export default function PaymentsFeesPanel() {
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [feeStatus, setFeeStatus] = useState('all');

  const payments = useResource(useCallback(() => api('/homeowner/payments'), []));
  const fees = useResource(useCallback(() => api('/homeowner/fees'), []));

  const paymentRows = asList(payments.data);
  const feeRows = asList(fees.data);

  return (
    <div className="mt-8 space-y-6">
      <ProposedFeesNotice />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Payment records" description="Company-collected milestone money events are recorded by admin. Legacy direct-UPI reference rows, if any, remain readable." loading={payments.loading} error={payments.error} empty={paymentRows.length === 0} emptyMessage="No payment records yet.">
          <div className="cc-toolbar">
            <label className="block">
              <span className="cc-label">Payment status</span>
              <select className="cc-input" value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}>
                <option value="all">All statuses</option>
                {Array.from(new Set(paymentRows.map((item) => pick(item, ['status'], '')).filter(Boolean))).map((status) => (
                  <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>
                ))}
              </select>
            </label>
          </div>
          {paymentRows.filter((item) => paymentStatus === 'all' || pick(item, ['status'], '') === paymentStatus).length === 0 ? (
            <div className="cc-empty mt-4">No payments match this status.</div>
          ) : (
            <ul className="mt-4 space-y-3">
              {paymentRows.filter((item) => paymentStatus === 'all' || pick(item, ['status'], '') === paymentStatus).map((payment, index) => (
                <li className="cc-record" key={payment?.id || index}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold">{money(pick(payment, ['amount'], null))}</p>
                    <Badge status={pick(payment, ['status'], '')} />
                  </div>
                  <dl className="cc-facts mt-3 text-xs">
                    <div><dt className="text-ink/70">Stage</dt><dd>{text(pick(payment, ['milestoneId', 'stage'], '—'))}</dd></div>
                    <div><dt className="text-ink/70">UPI reference</dt><dd>{text(pick(payment, ['upiRef', 'upiReference'], '—'))}</dd></div>
                    <div><dt className="text-ink/70">Recorded</dt><dd>{dateOf(pick(payment, ['createdAt'], null), true)}</dd></div>
                    <div><dt className="text-ink/70">Project</dt><dd>{shortId(pick(payment, ['projectId'], '—'))}</dd></div>
                  </dl>
                  <p className="mt-2 text-xs text-ink/70">
                    Contractor confirmation:{' '}
                    {payment?.confirmation
                      ? `${text(pick(payment.confirmation, ['status'], 'recorded'))}${payment.confirmation.note ? ` · ${text(payment.confirmation.note)}` : ''}`
                      : 'Not confirmed by contractor'}
                  </p>
                  {payment?.history?.length ? (
                    <details className="cc-details">
                      <summary>Payment history ({payment.history.length})</summary>
                      <pre>{JSON.stringify(payment.history, null, 2)}</pre>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Fee records" description="Proposed terms are shown separately from recorded fee rows." loading={fees.loading} error={fees.error} empty={feeRows.length === 0} emptyMessage="No fee records yet.">
          <div className="cc-toolbar">
            <label className="block">
              <span className="cc-label">Fee status</span>
              <select className="cc-input" value={feeStatus} onChange={(event) => setFeeStatus(event.target.value)}>
                <option value="all">All statuses</option>
                {Array.from(new Set(feeRows.map((item) => pick(item, ['status'], '')).filter(Boolean))).map((status) => (
                  <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>
                ))}
              </select>
            </label>
          </div>
          {feeRows.filter((item) => feeStatus === 'all' || pick(item, ['status'], '') === feeStatus).length === 0 ? (
            <div className="cc-empty mt-4">No fees match this status.</div>
          ) : (
            <ul className="mt-4 space-y-3">
              {feeRows.filter((item) => feeStatus === 'all' || pick(item, ['status'], '') === feeStatus).map((fee, index) => (
                <li className="cc-record" key={fee?.id || index}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold">{text(pick(fee, ['payerRole'], 'Fee'))} · {money(pick(fee, ['amount'], null))}</p>
                    <Badge status={pick(fee, ['status'], '')} />
                  </div>
                  <p className="mt-1 text-xs text-ink/70">Rate {text(pick(fee, ['rate'], '—'))} · {dateOf(pick(fee, ['createdAt'], null), true)}</p>
                  {fee?.correctsId ? <p className="mt-1 text-xs text-brass">Correction of fee {shortId(fee.correctsId)}</p> : null}
                  {fee?.reason ? <p className="mt-1 text-xs text-ink/70">Reason: {text(fee.reason)}</p> : null}
                  {fee?.projectSnapshot ? (
                    <details className="cc-details">
                      <summary>Project snapshot at recording</summary>
                      <pre>{JSON.stringify(fee.projectSnapshot, null, 2)}</pre>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <p className="cc-note">Fees are proposed business terms from each accepted agreement snapshot (rates may differ by agreement). There is no third-party fund-holding provider and no automatic settlement.</p>
    </div>
  );
}
