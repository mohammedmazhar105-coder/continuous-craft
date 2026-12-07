import { useCallback, useState } from 'react';
import { api, apiJson } from '../api.js';
import { Badge, Notice, Panel, asList, dateOf, pick, shortId, text, useResource } from '../shared/DashboardUI.jsx';

function eligibleKey(item) {
  return pick(item, ['projectId', 'id'], '');
}

function eligibleLabel(item) {
  return text(pick(item, ['title', 'projectTitle', 'reference'], `Project ${shortId(eligibleKey(item))}`));
}

export default function ReviewsPanel() {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ projectId: '', contractorId: '', rating: '5', comment: '' });
  const [editing, setEditing] = useState(null);

  const eligible = useResource(useCallback(() => api('/homeowner/reviews/eligible'), []));
  const reviews = useResource(useCallback(() => api('/homeowner/reviews'), []));
  const eligibleRows = asList(eligible.data);
  const reviewRows = asList(reviews.data?.reviews || reviews.data);

  function selectEligible(id) {
    const item = eligibleRows.find((entry) => String(eligibleKey(entry)) === String(id));
    setForm({
      projectId: id,
      contractorId: text(pick(item, ['contractorId'], pick(item?.contractor, ['id'], ''))),
      rating: '5',
      comment: '',
    });
  }

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(success);
      await Promise.all([eligible.reload(), reviews.reload()]);
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!form.projectId || !form.comment.trim()) {
      setError('Choose an eligible project and add a comment.');
      return;
    }
    const payload = {
      projectId: form.projectId,
      ...(form.contractorId && form.contractorId !== '—' ? { contractorId: form.contractorId } : {}),
      rating: Number(form.rating),
      comment: form.comment.trim(),
    };
    const ok = await run(() => apiJson('/homeowner/reviews', 'POST', payload), 'Review submitted for moderation.');
    if (ok) setForm({ projectId: '', contractorId: '', rating: '5', comment: '' });
  }

  async function update(event) {
    event.preventDefault();
    if (!editing?.comment?.trim()) return;
    const ok = await run(
      () => apiJson(`/homeowner/reviews/${editing.id}`, 'PUT', { rating: Number(editing.rating), comment: editing.comment.trim() }),
      'Review updated and returned to moderation.'
    );
    if (ok) setEditing(null);
  }

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-2">
      <Notice error={error} notice={notice} />
      <div className="space-y-6">
        <Panel title="Eligible projects" description="Only completed projects returned by the API can be reviewed." loading={eligible.loading} error={eligible.error} empty={eligibleRows.length === 0} emptyMessage="No completed projects are eligible for review.">
          <ul className="space-y-3">
            {eligibleRows.map((item, index) => (
              <li className="cc-record" key={eligibleKey(item) || index}>
                <p className="font-semibold">{eligibleLabel(item)}</p>
                <p className="mt-1 text-xs text-ink/70">Contractor {text(pick(item, ['contractorName', 'contractor?.businessName'], '—'))}</p>
                <button className="cc-btn-ghost mt-3 text-xs" onClick={() => selectEligible(eligibleKey(item))} type="button">Write review</button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title={editing ? 'Edit review' : 'Submit a review'} description="Rating and comment are recorded against a completed project.">
          <form className="space-y-4" onSubmit={editing ? update : submit}>
            {!editing ? (
              <>
                <label className="block">
                  <span className="cc-label">Eligible project</span>
                  <select className="cc-input" value={form.projectId} onChange={(event) => selectEligible(event.target.value)}>
                    <option value="">Select a project</option>
                    {eligibleRows.map((item, index) => (
                      <option key={eligibleKey(item) || index} value={eligibleKey(item)}>{eligibleLabel(item)}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="cc-label">Rating</span>
                  <select className="cc-input" value={form.rating} onChange={(event) => setForm({ ...form, rating: event.target.value })}>
                    {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="cc-label">Comment</span>
                  <textarea className="cc-input" rows="4" value={form.comment} onChange={(event) => setForm({ ...form, comment: event.target.value })} />
                </label>
                <button className="cc-btn-primary" disabled={busy} type="submit">Submit for moderation</button>
              </>
            ) : (
              <>
                <label className="block">
                  <span className="cc-label">Rating</span>
                  <select className="cc-input" value={editing.rating} onChange={(event) => setEditing({ ...editing, rating: event.target.value })}>
                    {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="cc-label">Comment</span>
                  <textarea className="cc-input" rows="4" value={editing.comment} onChange={(event) => setEditing({ ...editing, comment: event.target.value })} />
                </label>
                <div className="flex gap-2">
                  <button className="cc-btn-primary" disabled={busy} type="submit">Update review</button>
                  <button className="cc-btn-ghost" onClick={() => setEditing(null)} type="button">Cancel</button>
                </div>
              </>
            )}
          </form>
        </Panel>
      </div>

      <Panel title="My reviews" description="Moderation status and public visibility come from the API. Only pending or rejected reviews can be edited.">
        <ReviewList reviewRows={reviewRows} onEdit={setEditing} />
      </Panel>
    </div>
  );
}

function ReviewList({ reviewRows, onEdit }) {
  if (!reviewRows.length) return <div className="cc-empty">You have not submitted a review yet.</div>;
  return (
    <ul className="space-y-3">
      {reviewRows.map((review, index) => {
        const status = String(pick(review, ['moderationStatus', 'status'], ''));
        const canEdit = ['pending', 'rejected'].includes(status);
        return (
          <li className="cc-record" key={review?.id || index}>
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-semibold">Rating {text(pick(review, ['rating'], '—'))}</p>
              <Badge status={status} />
            </div>
            <p className="mt-1 text-sm">{text(pick(review, ['comment'], '—'))}</p>
            <p className="mt-1 text-xs text-ink/70">{dateOf(pick(review, ['createdAt'], null), true)}</p>
            <p className="mt-1 text-xs text-ink/70">Public visibility: {review?.published || review?.isPublished ? 'Published' : 'Not published'}</p>
            {canEdit ? (
              <button
                className="cc-btn-ghost mt-3 text-xs"
                onClick={() => onEdit({ id: review.id, rating: String(pick(review, ['rating'], 5)), comment: pick(review, ['comment'], '') })}
                type="button"
              >
                Edit review
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
