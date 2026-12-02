import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../../api.js';
import {
  Badge,
  Field,
  Notice,
  Panel,
  RecordList,
  asList,
  dateOf,
  pick,
  shortId,
  text,
  useResource,
} from '../../shared/DashboardUI.jsx';

function query(status) {
  return status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
}

export default function AdminReviews({ selectedId: linkedId = '' }) {
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState(linkedId);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reviews = useResource(useCallback(() => api(`/admin/reviews${query(status)}`), [status]));
  const rows = asList(reviews.data?.reviews || reviews.data?.items || reviews.data);
  const selected = rows.find((item) => String(item?.id) === String(selectedId)) || null;

  useEffect(() => {
    if (linkedId) setSelectedId(linkedId);
  }, [linkedId]);

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(success);
      await reviews.reload();
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function moderate(decision) {
    if (!selected) return;
    if (decision === 'rejected' && !reason.trim()) {
      setError('A reason is required to reject a review.');
      return;
    }
    const payload = { decision, reason: reason.trim() };
    const ok = await run(
      () => apiJson(`/admin/reviews/${selected.id}/decision`, 'POST', payload),
      decision === 'published' ? 'Review published.' : 'Review rejected.'
    );
    if (ok) setReason('');
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <Panel title="Review moderation queue" description="Homeowners submit reviews for completed projects. Publish or reject them through the API so the decision is audited." loading={reviews.loading} error={reviews.error} empty={rows.length === 0} emptyMessage="No reviews match this filter.">
        <div className="cc-toolbar">
          <Field label="Status">
            <select aria-label="Review status filter" className="cc-input" value={status} onChange={(event) => setStatus(event.target.value)}>
              {['all', 'pending', 'published', 'rejected'].map((value) => (
                <option key={value} value={value}>{value === 'all' ? 'All statuses' : value}</option>
              ))}
            </select>
          </Field>
        </div>
        <RecordList items={rows} emptyMessage="No reviews match this filter." render={(review, index) => (
          <button
            className={`w-full rounded-sm border p-3 text-left ${selectedId === review?.id ? 'border-secondary bg-secondary-container/30' : 'border-outline-variant'}`}
            key={review?.id || index}
            onClick={() => setSelectedId(review.id)}
            type="button"
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{text(pick(review, ['contractorName'], 'Contractor'))} · {text(pick(review, ['rating'], '—'))} stars</span>
              <Badge status={pick(review, ['status'], '')} />
            </span>
            <span className="mt-1 block text-xs text-ink/60">{shortId(review?.id)} · submitted {dateOf(pick(review, ['submittedAt'], null), true)}</span>
          </button>
        )} />
      </Panel>

      {selected ? (
        <Panel title={`Review ${shortId(selected.id)}`} description="Only published reviews appear on the public contractor profile.">
          <dl className="cc-facts text-sm">
            <div><dt className="text-xs text-ink/50">Contractor</dt><dd>{text(pick(selected, ['contractorName'], '—'))}</dd></div>
            <div><dt className="text-xs text-ink/50">Homeowner</dt><dd>{text(pick(selected, ['homeownerName'], '—'))}</dd></div>
            <div><dt className="text-xs text-ink/50">Rating</dt><dd>{text(pick(selected, ['rating'], '—'))} stars</dd></div>
            <div><dt className="text-xs text-ink/50">Status</dt><dd><Badge status={pick(selected, ['status'], '')} /></dd></div>
            <div><dt className="text-xs text-ink/50">Submitted</dt><dd>{dateOf(pick(selected, ['submittedAt'], null), true)}</dd></div>
            <div><dt className="text-xs text-ink/50">Moderation reason</dt><dd>{text(pick(selected, ['moderationReason'], '—'))}</dd></div>
          </dl>
          <p className="mt-4 text-sm">{text(pick(selected, ['comment'], '—'))}</p>
          {selected.status === 'pending' ? (
            <div className="mt-6 space-y-4 border-t border-outline-variant pt-5">
              <Field label="Reason (required to reject)">
                <textarea aria-label="Review moderation reason" className="cc-input" rows="3" value={reason} onChange={(event) => setReason(event.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button className="cc-btn-primary" disabled={busy} onClick={() => moderate('published')} type="button">Publish</button>
                <button className="cc-btn-ghost" disabled={busy} onClick={() => moderate('rejected')} type="button">Reject</button>
              </div>
            </div>
          ) : <p className="cc-note mt-5">This review has already been moderated.</p>}
        </Panel>
      ) : <div className="cc-empty mt-6">Select a review to moderate it.</div>}
    </div>
  );
}
