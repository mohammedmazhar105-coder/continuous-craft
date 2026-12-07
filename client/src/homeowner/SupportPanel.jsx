import { useCallback, useState } from 'react';
import { api, apiJson } from '../api.js';
import { Badge, Notice, Panel, RecordList, asList, dateOf, pick, shortId, text, useResource } from '../shared/DashboardUI.jsx';

export default function SupportPanel({ onNavigate }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ projectId: '', title: '', description: '' });

  const issues = useResource(useCallback(() => api('/homeowner/issues'), []));
  const projects = useResource(useCallback(() => api('/homeowner/projects'), []));
  const issueRows = asList(issues.data);
  const projectRows = asList(projects.data?.projects || projects.data);

  async function raise(event) {
    event.preventDefault();
    if (!form.projectId || !form.title.trim() || !form.description.trim()) {
      setError('Choose a project and add a title and description.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiJson(`/homeowner/projects/${form.projectId}/issues`, 'POST', {
        title: form.title.trim(),
        description: form.description.trim(),
      });
      setNotice('Issue recorded for Continuous Craft review.');
      setForm({ projectId: '', title: '', description: '' });
      issues.reload();
    } catch (err) {
      setError(err.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
      <Notice error={error} notice={notice} />
      <Panel title="Support &amp; project issues" description="Issues are attached to a project and reviewed by the Continuous Craft team." loading={issues.loading} error={issues.error} empty={issueRows.length === 0} emptyMessage="No project issues recorded.">
        <RecordList items={issueRows} render={(issue, index) => (
          <>
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-semibold">{text(pick(issue, ['title'], 'Issue'))}</p>
              <Badge status={pick(issue, ['status'], '')} />
            </div>
            <p className="mt-1 text-xs text-ink/70">Project {shortId(pick(issue, ['projectId'], '—'))} · milestone {shortId(pick(issue, ['milestoneId'], '—'))}</p>
            <p className="mt-2 text-sm">{text(pick(issue, ['description'], '—'))}</p>
            {issue?.resolution ? <p className="mt-2 text-xs text-forest">Resolution: {text(issue.resolution)}</p> : null}
            {issue?.history?.length ? (
              <details className="cc-details">
                <summary>History ({issue.history.length})</summary>
                <pre>{JSON.stringify(issue.history, null, 2)}</pre>
              </details>
            ) : null}
            {issue?.projectId ? (
              <button className="cc-btn-ghost mt-3 text-xs" onClick={() => onNavigate?.('projectsWorkspace', { projectId: issue.projectId })} type="button">Open project</button>
            ) : null}
          </>
        )} />
      </Panel>

      <div className="space-y-6">
        <Panel title="Raise an issue" loading={projects.loading} error={projects.error}>
          <form className="space-y-4" onSubmit={raise}>
            <label className="block">
              <span className="cc-label">Project</span>
              <select className="cc-input" value={form.projectId} onChange={(event) => setForm({ ...form, projectId: event.target.value })}>
                <option value="">Select a project</option>
                {projectRows.map((project, index) => (
                  <option key={project?.id || index} value={project?.id || ''}>{text(pick(project, ['title', 'reference'], `Project ${shortId(project?.id)}`))}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="cc-label">Title</span>
              <input className="cc-input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
            <label className="block">
              <span className="cc-label">Description</span>
              <textarea className="cc-input" rows="4" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <button className="cc-btn-primary" disabled={busy} type="submit">Record issue</button>
          </form>
        </Panel>
        <section className="cc-card p-6">
          <h3 className="font-display text-lg">Contacting Continuous Craft</h3>
          <p className="mt-2 text-sm text-ink/70">
            Project-related questions and disputes should be recorded against the project as an issue so the team has the
            agreement, milestone and proof context. Use in-app messages for contractor conversations.
          </p>
          <p className="cc-note mt-3">Notifications are in-app only. No WhatsApp, SMS or email delivery is claimed.</p>
          <button className="cc-btn-ghost mt-4" onClick={() => onNavigate?.('messages')} type="button">Open messages</button>
        </section>
      </div>
    </div>
  );
}
