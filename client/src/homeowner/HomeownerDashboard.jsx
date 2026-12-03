import { Badge, asList, countOf, dateOf, money, pick, shortId, text } from '../shared/DashboardUI.jsx';

function projectRef(project) {
  return text(pick(project, ['reference', 'referenceNumber', 'projectReference', 'id'], '—'));
}

function contractorName(item) {
  return text(pick(item, ['contractorName', 'businessName'], pick(item?.contractor, ['businessName', 'name'], '—')));
}

function actionTarget(item) {
  const type = String(pick(item, ['type', 'kind', 'actionType'], ''));
  if (type.includes('quote')) return 'quotes';
  if (type.includes('issue') || type.includes('support')) return 'support';
  if (type.includes('message')) return 'messages';
  if (type.includes('notification')) return 'notifications';
  if (type.includes('payment') || type.includes('fee')) return 'payments';
  if (type.includes('review')) return 'reviews';
  if (type.includes('milestone') || type.includes('project')) return 'projectsWorkspace';
  return item?.projectId ? 'projectsWorkspace' : 'dashboard';
}

/**
 * Phase 6 landing area. Every number below comes from /homeowner/dashboard;
 * no sample data, placeholder ratings or invented progress is rendered.
 */
export default function HomeownerDashboard({ session, summary, loading, error, onReload, onNavigate }) {
  const data = summary || {};
  const account = data.account || {};
  const activeProjects = asList(data.activeProjects);
  const awaitingAction = asList(data.awaitingAction);
  const quotes = asList(data.quotesAwaitingDecision);
  const milestones = asList(data.upcomingMilestones);
  const activity = asList(data.recentActivity);
  const unread = asList(data.unreadNotifications);
  const support = data.support || null;
  const unreadCount = countOf(data.unreadNotifications);

  const stats = [
    ['Active projects', activeProjects.length],
    ['Items awaiting your action', awaitingAction.length],
    ['Quotes awaiting decision', quotes.length],
    ['Unread notifications', unreadCount],
  ];

  function go(tab, options) {
    if (onNavigate) onNavigate(tab, options);
  }

  return (
    <div className="mt-8 space-y-6">
      <section className="cc-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="cc-label">Homeowner workspace</p>
            <h2 className="font-display text-3xl text-ink">
              Welcome{text(pick(account, ['name', 'fullName'], session?.name || session?.email)) !== '—'
                ? `, ${pick(account, ['name', 'fullName'], session?.name || session?.email)}`
                : ''}
            </h2>
            <p className="mt-2 text-sm text-ink/60">
              {text(pick(account, ['email'], session?.email))} · {text(pick(account, ['phone'], '—'))}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="cc-btn-ghost" disabled={loading} onClick={onReload} type="button">Refresh</button>
            <button className="cc-btn-primary" onClick={() => go('new')} type="button">New project brief</button>
          </div>
        </div>
        {loading ? <p className="cc-loading mt-4" role="status">Loading dashboard…</p> : null}
        {error ? <p className="cc-error mt-4" role="alert">{error}</p> : null}
        {!loading && !error ? (
          <div className="cc-grid mt-6">
            {stats.map(([label, value]) => (
              <div className="cc-stat" key={label}>
                <p className="text-xs text-ink/50">{label}</p>
                <p className="cc-stat-value">{Number.isFinite(value) ? value : 0}</p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="cc-card p-6">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-4">
            <h3 className="font-display text-xl">Active projects</h3>
            <button className="text-xs font-semibold text-secondary" onClick={() => go('projectsWorkspace')} type="button">My projects</button>
          </div>
          {loading ? <p className="cc-loading" role="status">Loading projects…</p> : null}
          {!loading && activeProjects.length === 0 ? <div className="cc-empty">No active projects recorded.</div> : null}
          {!loading && activeProjects.length > 0 ? (
            <ul className="space-y-3">
              {activeProjects.map((project, index) => (
                <li className="cc-record" key={project?.id || index}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{text(pick(project, ['title', 'briefTitle'], projectRef(project)))}</p>
                      <p className="mt-1 text-xs text-ink/60">Ref {projectRef(project)} · {contractorName(project)}</p>
                    </div>
                    <Badge status={pick(project, ['status'], '')} />
                  </div>
                  <p className="mt-2 text-xs text-ink/60">
                    Agreed {money(pick(project, ['agreedAmount', 'amount'], null))} · Next milestone{' '}
                    {text(pick(project, ['nextMilestone', 'nextMilestoneTitle'], pick(project?.nextMilestone, ['title'], '—')))}
                  </p>
                  <button className="mt-3 text-xs font-semibold text-secondary" onClick={() => go('projectsWorkspace', { projectId: project?.id })} type="button">
                    Open tracker
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="cc-card p-6">
          <div className="mb-4 border-b border-line pb-4">
            <h3 className="font-display text-xl">Awaiting your action</h3>
            <p className="mt-1 text-xs text-ink/60">Items the API marks as requiring a homeowner decision.</p>
          </div>
          {loading ? <p className="cc-loading" role="status">Loading actions…</p> : null}
          {!loading && awaitingAction.length === 0 ? <div className="cc-empty">Nothing is awaiting your action.</div> : null}
          {!loading && awaitingAction.length > 0 ? (
            <ul className="space-y-3">
              {awaitingAction.map((item, index) => (
                <li className="cc-record" key={item?.id || index}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{text(pick(item, ['title', 'label', 'description'], 'Action required'))}</p>
                      <p className="mt-1 text-xs text-ink/60">{text(pick(item, ['detail', 'message'], ''))}</p>
                    </div>
                    <Badge status={pick(item, ['status'], '')} />
                  </div>
                  <button className="mt-3 text-xs font-semibold text-secondary" onClick={() => go(actionTarget(item), { projectId: item?.projectId })} type="button">
                    Review action
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="cc-card p-6">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-4">
            <h3 className="font-display text-xl">Quotes awaiting decision</h3>
            <button className="text-xs font-semibold text-secondary" onClick={() => go('quotes')} type="button">Compare quotes</button>
          </div>
          {loading ? <p className="cc-loading" role="status">Loading quotes…</p> : null}
          {!loading && quotes.length === 0 ? <div className="cc-empty">No quotes are awaiting a decision.</div> : null}
          {!loading && quotes.length > 0 ? (
            <ul className="space-y-3">
              {quotes.map((quote, index) => (
                <li className="cc-record" key={quote?.id || index}>
                  <p className="font-semibold">{contractorName(quote)}</p>
                  <p className="mt-1 text-xs text-ink/60">
                    {money(pick(quote, ['amount', 'totalAmount'], null))} · valid until {dateOf(pick(quote, ['validUntil'], null))}
                  </p>
                  <button className="mt-2 text-xs font-semibold text-secondary" onClick={() => go('quotes')} type="button">Review quote</button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="cc-card p-6">
          <div className="mb-4 border-b border-line pb-4">
            <h3 className="font-display text-xl">Upcoming milestones</h3>
          </div>
          {loading ? <p className="cc-loading" role="status">Loading milestones…</p> : null}
          {!loading && milestones.length === 0 ? <div className="cc-empty">No upcoming milestone actions recorded.</div> : null}
          {!loading && milestones.length > 0 ? (
            <ul className="space-y-3">
              {milestones.map((milestone, index) => (
                <li className="cc-record" key={milestone?.id || index}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{text(pick(milestone, ['title', 'name'], 'Milestone'))}</p>
                      <p className="mt-1 text-xs text-ink/60">
                        Ref {pick(milestone, ['projectReference', 'reference'], milestone?.projectId ? shortId(milestone.projectId) : '—')} · due {dateOf(pick(milestone, ['dueDate', 'expectedDate'], null))}
                      </p>
                    </div>
                    <Badge status={pick(milestone, ['status'], '')} />
                  </div>
                  {milestone?.projectId ? (
                    <button className="mt-2 text-xs font-semibold text-secondary" onClick={() => go('projectsWorkspace', { projectId: milestone.projectId })} type="button">
                      Open milestone
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="cc-card p-6">
          <div className="mb-4 border-b border-line pb-4">
            <h3 className="font-display text-xl">Recent activity</h3>
          </div>
          {loading ? <p className="cc-loading" role="status">Loading activity…</p> : null}
          {!loading && activity.length === 0 ? <div className="cc-empty">No recent activity recorded.</div> : null}
          {!loading && activity.length > 0 ? (
            <ol className="space-y-3">
              {activity.map((entry, index) => (
                <li className="cc-record" key={entry?.id || index}>
                  <p className="text-sm">{text(pick(entry, ['description', 'title', 'action'], 'Activity recorded'))}</p>
                  <p className="mt-1 text-xs text-ink/50">
                    {entry?.actorName ? `${text(entry.actorName)}${entry?.actorRole ? ` · ${text(entry.actorRole)}` : ''} · ` : ''}
                    {dateOf(pick(entry, ['createdAt', 'at', 'timestamp'], null), true)}
                  </p>
                </li>
              ))}
            </ol>
          ) : null}
        </section>

        <div className="space-y-6">
          <section className="cc-card p-6">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-4">
              <h3 className="font-display text-xl">Notifications</h3>
              <button className="text-xs font-semibold text-secondary" onClick={() => go('notifications')} type="button">All notifications</button>
            </div>
            {loading ? <p className="cc-loading" role="status">Loading notifications…</p> : null}
            {!loading && unread.length === 0 ? <div className="cc-empty">No unread notifications.</div> : null}
            {!loading && unread.length > 0 ? (
              <ul className="space-y-3">
                {unread.map((item, index) => (
                  <li className="cc-record" key={item?.id || index}>
                    <p className="text-sm">{text(pick(item, ['title', 'message', 'body'], 'Notification'))}</p>
                    <p className="mt-1 text-xs text-ink/50">{dateOf(pick(item, ['createdAt'], null), true)}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="cc-note mt-4">Notifications are in-app only. No WhatsApp, SMS or email delivery is claimed.</p>
          </section>

          <section className="cc-card p-6">
            <h3 className="font-display text-xl">Support</h3>
            <p className="mt-2 text-sm text-ink/60">
              {text(pick(support, ['message', 'description'], 'Project-related issues are recorded against the project and reviewed by the Continuous Craft team.'))}
            </p>
            <button className="cc-btn-ghost mt-4" onClick={() => go('support')} type="button">Open support &amp; issues</button>
          </section>
        </div>
      </div>
    </div>
  );
}
