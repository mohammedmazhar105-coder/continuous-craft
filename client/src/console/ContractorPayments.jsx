import { useCallback, useState } from 'react';
import { api } from '../api.js';
import { Badge, Panel, ProposedFeesNotice, asList, dateOf, money, pick, shortId, text, useResource } from '../shared/DashboardUI.jsx';
import { PAYMENT_WORDING } from '../shared/paymentWording.js';

export default function ContractorPayments() {
  const [filter, setFilter] = useState('all');
  const payments = useResource(useCallback(() => api('/contractor/payments'), []));
  const rows = asList(payments.data?.payments || payments.data);
  const visibleRows = rows.filter((p) => filter === 'all' || String(p?.status || '') === filter);

  return (
    <div className="mt-8 space-y-6">
      <ProposedFeesNotice />
      <Panel
        title="Payment records"
        description={PAYMENT_WORDING.paidToCraftHelp + ' ' + PAYMENT_WORDING.releasedToContractorHelp}
        loading={payments.loading}
        error={payments.error}
        empty={rows.length === 0}
        emptyMessage="No payment records yet."
      >
        <div className="cc-toolbar">
          <label className="block">
            <span className="cc-label">Status</span>
            <select aria-label="Payment status filter" className="cc-input" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All</option>
              <option value="recorded">Recorded</option>
              <option value="received">Received</option>
            </select>
          </label>
        </div>
        {visibleRows.length === 0 ? <div className="cc-empty mt-4">No payments match this filter.</div> : (
          <ul className="mt-4 space-y-3">
            {visibleRows.map((payment, index) => (
              <li className="cc-record" key={pick(payment, ['id', 'paymentId'], index)}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{money(pick(payment, ['amount'], null))}</p>
                    <p className="mt-0.5 text-xs text-ink/70">{text(pick(payment, ['milestoneTitle', 'stage'], '-'))} ? {shortId(pick(payment, ['projectId'], '-'))}</p>
                  </div>
                  <Badge status={pick(payment, ['status'], '')} />
                </div>
                <dl className="cc-facts mt-3 text-xs">
                  <div><dt className="text-ink/70">Reference</dt><dd>{text(pick(payment, ['upiRef', 'upiReference', 'reference'], '-'))}</dd></div>
                  <div><dt className="text-ink/70">Recorded</dt><dd>{dateOf(pick(payment, ['createdAt'], null), true)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="cc-note">{PAYMENT_WORDING.noAutoRelease}</p>
    </div>
  );
}
