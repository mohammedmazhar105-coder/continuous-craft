import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Badge, DataState, Panel, asList, dateOf, money, pick, shortId, text, useResource } from '../shared/DashboardUI.jsx';
import { useI18n } from '../shared/i18n/I18nContext.jsx';

function idsFrom(payload) {
  const rows = asList(payload);
  return rows
    .map((item) => pick(item, ['contractorId', 'contractorProfileId'], pick(item?.contractor, ['id'], item?.id)))
    .filter((id) => id !== '—' && id !== undefined && id !== null)
    .map(String);
}

/**
 * Saved contractors are homeowner-private. A 401 simply means there is no
 * homeowner session on this public page; authorization is enforced server-side.
 */
export function useSavedContractors() {
  const [ids, setIds] = useState([]);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(async () => {
    try {
      const payload = await api('/homeowner/saved-contractors');
      setIds(idsFrom(payload));
      setError('');
    } catch {
      setIds([]);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload, nonce]);

  async function toggle(contractorId) {
    const saved = ids.includes(String(contractorId));
    setBusyId(String(contractorId));
    setError('');
    try {
      await api(`/homeowner/saved-contractors/${contractorId}`, { method: saved ? 'DELETE' : 'POST' });
      setIds((current) => saved ? current.filter((id) => id !== String(contractorId)) : [...current, String(contractorId)]);
      return true;
    } catch (err) {
      setError(err.message || 'Could not update saved contractors.');
      return false;
    } finally {
      setBusyId('');
    }
  }

  return { ids, busyId, error, toggle, reload: () => setNonce((current) => current + 1) };
}

export function SaveContractorButton({ contractorId, savedIds = [], onToggle, busy = false, variant = 'public' }) {
  const { t } = useI18n();
  const saved = savedIds.map(String).includes(String(contractorId));
  const className = variant === 'public'
    ? 'inline-flex min-h-11 items-center gap-1 rounded-lg border border-secondary px-space-sm py-2 font-label-md text-secondary transition-colors hover:bg-secondary hover:text-on-secondary'
    : 'cc-btn-ghost text-xs';
  return (
    <button
      aria-pressed={saved}
      className={className}
      disabled={busy || !contractorId}
      onClick={() => onToggle?.(contractorId)}
      type="button"
    >
      {saved ? t('saved.savedRemove') : t('saved.save')}
    </button>
  );
}

export function SavedContractorsPanel({ onOpenContractor }) {
  const resource = useResource(useCallback(() => api('/homeowner/saved-contractors'), []));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const saved = useSavedContractors();
  const rows = asList(resource.data);

  async function remove(id) {
    setError('');
    setNotice('');
    const ok = await saved.toggle(id);
    if (ok) {
      setNotice('Contractor removed from saved list.');
      resource.reload();
    } else {
      setError(saved.error);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      {error ? <p className="cc-error" role="alert">{error}</p> : null}
      {notice ? <p className="cc-success" role="status">{notice}</p> : null}
      <Panel title="Saved contractors" description="Private homeowner shortlist. Quotes remain visible only to the homeowner." loading={resource.loading} error={resource.error} empty={rows.length === 0} emptyMessage="No contractors saved yet. Use Save contractor on a public profile.">
        <ul className="space-y-3">
          {rows.map((item, index) => {
            const contractor = item?.contractor || item;
            const id = pick(item, ['contractorId', 'contractorProfileId'], contractor?.id);
            const quote = item?.quote || item?.savedQuote || item?.latestQuote;
            return (
              <li className="cc-record" key={item?.id || id || index}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{text(pick(contractor, ['businessName', 'name'], `Contractor ${shortId(id)}`))}</p>
                    <p className="mt-1 text-xs text-ink/70">Saved {dateOf(pick(item, ['savedAt', 'createdAt'], null), true)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onOpenContractor && id ? (
                      <button className="cc-btn-ghost text-xs" onClick={() => onOpenContractor(id)} type="button">View public profile</button>
                    ) : null}
                    <SaveContractorButton contractorId={id} savedIds={[id]} onToggle={remove} busy={saved.busyId === String(id)} variant="console" />
                  </div>
                </div>
                {quote ? (
                  <p className="mt-2 text-xs text-ink/70">
                    Saved quote: {money(pick(quote, ['amount'], null))} · {text(pick(quote, ['packageLevel'], '—'))} ·{' '}
                    <Badge status={pick(quote, ['status', 'homeownerDecision'], '')} />
                  </p>
                ) : <p className="mt-2 text-xs text-ink/70">No quote saved with this contractor.</p>}
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
