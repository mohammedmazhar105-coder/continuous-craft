import { useCallback, useEffect, useState } from 'react';
import { useI18n } from './i18n/I18nContext.jsx';

export function asList(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (value && typeof value === 'object') {
    const nested = value.items || value.saved || value.savedContractors || value.projects || value.contractors || value.threads || value.messages || value.records || value.logs || value.reviews;
    return Array.isArray(nested) ? nested.filter(Boolean) : [];
  }
  return [];
}

export function text(value) {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function shortId(value) {
  return value ? String(value).slice(0, 8) : '—';
}

export function money(value) {
  if (value === undefined || value === null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(number);
}

export function percent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const pct = number <= 1 ? number * 100 : number;
  const rounded = Math.round(pct * 100) / 100;
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${label}%`;
}

export function dateOf(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return withTime ? date.toLocaleString() : date.toLocaleDateString();
}

export function pick(object, keys, fallback = '—') {
  if (!object) return fallback;
  for (const key of keys) {
    const value = object[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return fallback;
}

export function countOf(value) {
  if (typeof value === 'number') return value;
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    const nested = value.count ?? value.unreadCount ?? value.total ?? value.items?.length;
    return Number.isFinite(Number(nested)) ? Number(nested) : 0;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Small data loader shared by every dashboard panel. Gives each panel the same
 * loading / error / success lifecycle without hiding authorization in the UI.
 */
export function useResource(loader, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    Promise.resolve()
      .then(loader)
      .then((data) => {
        if (active) setState({ data, loading: false, error: '' });
      })
      .catch((err) => {
        if (active) setState({ data: null, loading: false, error: err?.message || 'Request failed.' });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loader, nonce, ...deps]);

  const reload = useCallback(() => setNonce((current) => current + 1), []);
  return { ...state, reload };
}

export function DataState({ loading, error, empty = false, emptyMessage = 'No records yet.', children }) {
  if (loading) {
    return <p className="cc-loading" role="status">Loading…</p>;
  }
  if (error) {
    return <p className="cc-error" role="alert">{error}</p>;
  }
  if (empty) {
    return (
      <div className="cc-empty">
        {emptyMessage}
      </div>
    );
  }
  return children;
}

export function Panel({ title, description, action, loading, error, empty, emptyMessage, children, className = '' }) {
  return (
    <section className={`cc-card p-6 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            {title ? <h2 className="font-display text-xl text-ink">{title}</h2> : null}
            {description ? <p className="mt-1 text-xs text-ink/70">{description}</p> : null}
          </div>
          {action}
        </div>
      )}
      <DataState loading={loading} error={error} empty={empty} emptyMessage={emptyMessage}>
        {children}
      </DataState>
    </section>
  );
}

export function Notice({ error, notice }) {
  return (
    <>
      {error ? <p className="cc-error mt-6" role="alert">{error}</p> : null}
      {notice ? <p className="cc-success mt-6" role="status">{notice}</p> : null}
    </>
  );
}

export function Badge({ status, children }) {
  const value = children === undefined ? status : children;
  return (
    <span className="cc-badge" data-status={status || ''}>
      {text(value).replaceAll('_', ' ')}
    </span>
  );
}

export function Field({ label, children, hint, htmlFor }) {
  return (
    <label className="block" htmlFor={htmlFor}>
      <span className="cc-label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-ink/70">{hint}</span> : null}
    </label>
  );
}

export function FactList({ facts }) {
  return (
    <dl className="cc-facts text-sm">
      {facts.filter(Boolean).map(([label, value, key]) => (
        <div key={key || label}>
          <dt className="text-xs text-ink/70">{label}</dt>
          <dd className="mt-0.5 break-words font-medium text-ink">{value === undefined || value === null || value === '' ? '—' : value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function RecordList({ items, render, emptyMessage = 'No records yet.' }) {
  const rows = asList(items);
  if (!rows.length) return <div className="cc-empty">{emptyMessage}</div>;
  return (
    <ul className="space-y-3">
      {rows.map((item, index) => (
        <li className="cc-record" key={item?.id || index}>
          {render(item, index)}
        </li>
      ))}
    </ul>
  );
}

export function Pagination({ pagination, onPageChange, loading = false }) {
  const { t } = useI18n();
  if (!pagination || !Number.isFinite(Number(pagination.total))) return null;
  const page = Number(pagination.page) || 1;
  const totalPages = Number(pagination.totalPages) || 0;
  const total = Number(pagination.total) || 0;
  const disabled = loading || totalPages <= 1;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-sm">
      <p className="text-xs text-ink/70">
        {t('common.page')} {page} {t('common.of')} {Math.max(totalPages, 1)} · {total} {total === 1 ? t('common.record') : t('common.records')}
      </p>
      <div className="flex gap-2">
        <button
          className="cc-btn-ghost text-xs"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange?.(page - 1)}
          type="button"
        >
          {t('common.previous')}
        </button>
        <button
          className="cc-btn-ghost text-xs"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange?.(page + 1)}
          type="button"
        >
          {t('common.next')}
        </button>
      </div>
    </div>
  );
}

export function ProposedFeesNotice({ detail, homeownerFeeRate, contractorFeeRate }) {
  const hasRates = Number.isFinite(Number(homeownerFeeRate)) && Number.isFinite(Number(contractorFeeRate));
  const homeownerZero = hasRates && Number(homeownerFeeRate) === 0;
  const rateText = hasRates
    ? homeownerZero
      ? `No platform fee applies to the homeowner. Proposed contractor fee ${percent(contractorFeeRate)}.`
      : `Proposed homeowner fee ${percent(homeownerFeeRate)} / contractor fee ${percent(contractorFeeRate)}.`
    : 'Proposed platform fees are shown from the accepted agreement snapshot when available.';
  return (
    <div className="cc-fee-notice" role="note">
      <p className="font-semibold">Proposed fee terms only</p>
      <p className="mt-1 text-xs text-ink/70">
        {rateText} Subject to commercial and CA validation. Milestones are paid to Continuous Craft and released to the contractor by admin record.
        Nothing is released or refunded automatically.
      </p>
      {detail ? <p className="mt-2 text-xs text-ink/70">{detail}</p> : null}
    </div>
  );
}

export function DetailsToggle({ label = 'View raw record fields', value }) {
  if (!value) return null;
  return (
    <details className="cc-details">
      <summary>{label}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

/** Drops secret-looking fields before displaying audit / admin records. */
export function safeJson(value) {
  const blocked = /password|secret|token|credential|apikey|api_key|session/i;
  function clean(input, depth) {
    if (depth > 5) return '[truncated]';
    if (Array.isArray(input)) return input.slice(0, 20).map((item) => clean(item, depth + 1));
    if (input && typeof input === 'object') {
      return Object.fromEntries(
        Object.entries(input)
          .filter(([key]) => !blocked.test(key))
          .map(([key, item]) => [key, clean(item, depth + 1)])
      );
    }
    return input;
  }
  return JSON.stringify(clean(value, 0), null, 2);
}
