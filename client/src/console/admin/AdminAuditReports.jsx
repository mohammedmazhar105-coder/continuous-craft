import { useCallback, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Field, Panel, Pagination, RecordList, asList, dateOf, pick, safeJson, shortId, text, useResource } from '../../shared/DashboardUI.jsx';

const REPORTS = [
  ['onboarding', 'Onboarding'],
  ['projects', 'Projects'],
  ['issues', 'Issues'],
  ['payments', 'Payments'],
  ['fees', 'Fees'],
  ['users', 'User activity'],
  ['bottlenecks', 'Bottlenecks'],
];

function DateFilters({ from, to, setFrom, setTo }) {
  return (
    <div className="cc-toolbar">
      <Field label="From"><input aria-label="From date" className="cc-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
      <Field label="To"><input aria-label="To date" className="cc-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></Field>
    </div>
  );
}

function queryOf(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && value !== 'all') search.set(key, value);
  }
  const value = search.toString();
  return value ? `?${value}` : '';
}

export function AuditLogsPanel() {
  const [actorId, setActorId] = useState('');
  const [action, setAction] = useState('');
  const [targetType, setTargetType] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const logs = useResource(useCallback(() => api(`/admin/audit-logs${queryOf({ actorId, action, targetType, from, to, page: page > 1 ? page : '' })}`), [actorId, action, targetType, from, to, page]));
  const rows = asList(logs.data?.logs || logs.data?.items || logs.data);

  return (
    <div className="mt-8 space-y-6">
      <Panel title="Audit logs" description="Actor, action, target and timestamp with safe before/after display. Sensitive fields are stripped." loading={logs.loading} error={logs.error} empty={rows.length === 0} emptyMessage="No audit events match these filters.">
        <div className="cc-toolbar">
          <Field label="Actor id"><input aria-label="Audit actor id" className="cc-input" value={actorId} onChange={(event) => { setActorId(event.target.value); setPage(1); }} placeholder="User id" /></Field>
          <Field label="Action"><input aria-label="Audit action" className="cc-input" value={action} onChange={(event) => { setAction(event.target.value); setPage(1); }} placeholder="e.g. approve" /></Field>
          <Field label="Target type">
            <select aria-label="Audit target type" className="cc-input" value={targetType} onChange={(event) => { setTargetType(event.target.value); setPage(1); }}>
              <option value="all">All targets</option>
              {['contractor', 'project', 'issue', 'payment', 'fee', 'setting', 'user'].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </Field>
        </div>
        <DateFilters from={from} to={to} setFrom={(value) => { setFrom(value); setPage(1); }} setTo={(value) => { setTo(value); setPage(1); }} />
        {rows.length === 0 ? null : (
          <div className="cc-table-wrap mt-4">
            <table className="cc-table">
              <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Before / after</th></tr></thead>
              <tbody>
                {rows.map((entry, index) => (
                  <tr key={entry?.id || index}>
                    <td>{dateOf(pick(entry, ['createdAt', 'timestamp', 'at'], null), true)}</td>
                    <td>{text(pick(entry, ['actorEmail', 'actorId'], '—'))}</td>
                    <td><Badge status={pick(entry, ['action'], '')} /></td>
                    <td>{text(pick(entry, ['targetType'], '—'))} {shortId(pick(entry, ['targetId'], ''))}</td>
                    <td>
                      {entry?.before || entry?.after ? (
                        <details className="cc-details">
                          <summary>View change</summary>
                          <pre>{safeJson({ before: entry.before, after: entry.after })}</pre>
                        </details>
                      ) : <span className="text-xs text-ink/70">No field-level change recorded</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination loading={logs.loading} onPageChange={setPage} pagination={logs.data?.pagination} />
      </Panel>
    </div>
  );
}

function renderReportValue(value, depth = 0) {
  if (value === undefined || value === null || value === '') return <span>—</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="text-ink/70">No rows</span>;
    return (
      <ul className="space-y-2">
        {value.slice(0, 50).map((item, index) => (
          <li className="cc-record" key={item?.id || index}>
            {item && typeof item === 'object' ? (
              <dl className="cc-facts text-xs">
                {Object.entries(item).filter(([key]) => !/password|secret|token/i.test(key)).map(([key, cell]) => (
                  <div key={key}><dt className="text-ink/70">{key.replaceAll('_', ' ')}</dt><dd>{renderReportValue(cell, depth + 1)}</dd></div>
                ))}
              </dl>
            ) : <span>{text(item)}</span>}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === 'object') {
    if (depth > 1) return <code>{safeJson(value)}</code>;
    return (
      <dl className="cc-facts text-sm">
        {Object.entries(value).filter(([key]) => !/password|secret|token/i.test(key)).map(([key, cell]) => (
          <div key={key}><dt className="text-xs text-ink/70">{key.replaceAll('_', ' ')}</dt><dd>{renderReportValue(cell, depth + 1)}</dd></div>
        ))}
      </dl>
    );
  }
  return <span>{text(value)}</span>;
}

export function ReportsPanel() {
  const [report, setReport] = useState('onboarding');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const data = useResource(useCallback(() => api(`/admin/reports${queryOf({ report, from, to, page: page > 1 ? page : '' })}`), [report, from, to, page]));

  return (
    <div className="mt-8 space-y-6">
      <Panel title="Reports" description="Live records only. No estimates are presented as actual revenue; fee stages are separated." loading={data.loading} error={data.error}>
        <div className="cc-toolbar">
          <Field label="Report">
            <select aria-label="Report type" className="cc-input" value={report} onChange={(event) => { setReport(event.target.value); setPage(1); }}>
              {REPORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </Field>
        </div>
        <DateFilters from={from} to={to} setFrom={(value) => { setFrom(value); setPage(1); }} setTo={(value) => { setTo(value); setPage(1); }} />
        {data.error ? null : (
          <div className="mt-6 space-y-6">
            {renderReportValue(data.data)}
          </div>
        )}
        <Pagination loading={data.loading} onPageChange={setPage} pagination={data.data?.pagination} />
        {!data.loading && !data.error && !data.data ? <div className="cc-empty">No report data returned.</div> : null}
        {report === 'fees' ? (
          <p className="cc-note mt-6">
            Fee report rows distinguish proposed, due, recorded and confirmed-collected values as returned by the server.
            Proposed defaults are not revenue.
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
