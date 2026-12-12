import { useCallback } from 'react';
import { api } from '../api.js';
import { Badge, asList, dateOf, pick, text, useResource } from '../shared/DashboardUI.jsx';
import { useI18n } from '../shared/i18n/I18nContext.jsx';

/** Published-only reviews. No rating or count is invented when the API returns none. */
export default function PublicReviews({ contractorId }) {
  const { t } = useI18n();
  const resource = useResource(useCallback(() => api(`/public/contractors/${contractorId}/reviews`), [contractorId]));
  const data = resource.data || {};
  const items = asList(data.items || data.reviews);

  return (
    <section className="rounded-xl bg-surface-container-lowest p-space-md shadow-sm lg:p-space-xl">
      <div className="flex flex-col gap-space-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="font-label-md uppercase tracking-wider text-secondary">{t('reviews.eyebrow')}</span>
          <h2 className="mt-1 font-headline-md text-on-surface">{t('reviews.title')}</h2>
        </div>
        <span className="font-label-subscript text-on-surface-variant">{t('reviews.subtitle')}</span>
      </div>
      <div className="mt-space-md flex flex-wrap gap-space-lg text-body-md text-on-surface">
        <span>{t('reviews.average')} <strong>{data.averageRating ?? '—'}</strong></span>
        <span>{t('reviews.published')} <strong>{data.totalReviews ?? items.length ?? 0}</strong></span>
      </div>
      {resource.loading ? <p className="cc-loading mt-space-md" role="status">{t('reviews.loading')}</p> : null}
      {resource.error ? <p className="cc-error mt-space-md" role="alert">{resource.error}</p> : null}
      {!resource.loading && !resource.error && items.length === 0 ? (
        <div className="cc-empty mt-space-md">{t('reviews.empty')}</div>
      ) : null}
      {!resource.loading && !resource.error && items.length > 0 ? (
        <ul className="mt-space-md space-y-space-sm">
          {items.map((review, index) => (
            <li className="cc-record" key={review?.id || index}>
              <div className="flex flex-wrap justify-between gap-2">
                <p className="font-semibold">{t('reviews.rating')} {text(pick(review, ['rating'], '—'))}</p>
                {review?.status ? <Badge status={pick(review, ['status'], '')} /> : null}
              </div>
              <p className="mt-1 text-sm">{text(pick(review, ['comment'], '—'))}</p>
              <p className="mt-1 text-xs text-on-surface-variant">{dateOf(pick(review, ['publishedAt', 'createdAt'], null), true)}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
