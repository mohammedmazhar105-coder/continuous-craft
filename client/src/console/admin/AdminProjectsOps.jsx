import { useCallback, useState } from 'react';
import { api } from '../../api.js';
import WhatsAppButton from '../../shared/WhatsAppButton.jsx';
import {
  Badge,
  DetailsToggle,
  Field,
  Panel,
  RecordList,
  asList,
  dateOf,
  money,
  pick,
  shortId,
  text,
  useResource,
} from '../../shared/DashboardUI.jsx';

export default function AdminProjectsOps() {
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');

  const projects = useResource(useCallback(() => api('/admin/projects'), []));
  const detail = useResource(
    useCallback(() => (selectedId ? api(`/admin/projects/${selectedId}/detail`) : Promise.resolve(null)), [selectedId])
  );

  const rows = asList(projects.data?.projects || projects.data);
  const filtered = rows.filter((project) => {
    if (status !== 'all' && pick(project, ['status'], '') !== status) return false;
    if (!search.trim()) return true;
    return [shortId(project?.id), pick(project, ['reference', 'title'], ''), pick(project, ['homeownerName', 'contractorName'], '')]
      .join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });

  const data = detail.data || {};
  const project = data.project || null;
  const agreement = data.agreement || null;
  const milestones = asList(data.milestones);
  const history = asList(data.history);
  const flags = asList(data.interventionFlags || data.flags);

  return (
    <div className="mt-8 space-y-6">
      <Panel title="Project management" description="Associations, accepted agreement, milestone proofs and history. Agreements are never edited here." loading={projects.loading} error={projects.error} empty={rows.length === 0} emptyMessage="No projects recorded.">
        <div className="cc-toolbar">
          <Field label="Search">
            <input aria-label="Search projects" className="cc-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Reference, homeowner or contractor" />
          </Field>
          <Field label="Status">
            <select aria-label="Project status filter" className="cc-input" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              {Array.from(new Set(rows.map((item) => pick(item, ['status'], '')).filter(Boolean))).map((value) => (
                <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </Field>
        </div>
        {filtered.length === 0 ? <div className="cc-empty mt-4">No projects match these filters.</div> : null}
        {filtered.length > 0 ? (
          <div className="cc-table-wrap mt-4">
            <table className="cc-table">
              <thead><tr><th>Project</th><th>Homeowner</th><th>Contractor</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filtered.map((item, index) => (
                  <tr key={item?.id || index}>
                    <td>
                      <p className="font-semibold">{text(pick(item, ['title', 'reference'], `Project ${shortId(item?.id)}`))}</p>
                      <p className="text-xs text-ink/70">{shortId(item?.id)} · {money(pick(item, ['agreedAmount', 'amount'], null))}</p>
                    </td>
                    <td>{text(pick(item, ['homeownerName', 'homeowner?.name'], '—'))}</td>
                    <td>{text(pick(item, ['contractorName', 'contractor?.businessName'], '—'))}</td>
                    <td><Badge status={pick(item, ['status'], '')} /></td>
                    <td><button className="text-xs font-semibold text-secondary" onClick={() => setSelectedId(item.id)} type="button">Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>

      {selectedId ? (
        <Panel title={project ? `Project ${shortId(project.id)}` : 'Project detail'} loading={detail.loading} error={detail.error}>
          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <h3 className="font-display text-lg">Accepted agreement</h3>
              {agreement ? (
                <div className="mt-3 space-y-3 text-sm">
                  <dl className="cc-facts">
                    <div><dt className="text-xs text-ink/70">Version</dt><dd>{text(pick(agreement, ['version'], '—'))}</dd></div>
                    <div><dt className="text-xs text-ink/70">Status</dt><dd><Badge status={pick(agreement, ['status'], '')} /></dd></div>
                    <div><dt className="text-xs text-ink/70">Agreed amount</dt><dd>{money(pick(agreement, ['agreedAmount'], null))}</dd></div>
                    <div><dt className="text-xs text-ink/70">Acceptance</dt><dd>{dateOf(pick(agreement, ['homeownerAcceptedAt'], null))} / {dateOf(pick(agreement, ['contractorAcceptedAt'], null))}</dd></div>
                  </dl>
                  <p className="cc-note">Accepted agreements are immutable. Only a new version accepted by both parties can change scope or amount.</p>
                  <DetailsToggle label="View accepted snapshots" value={{
                    scope: agreement.scopeSnapshot,
                    quote: agreement.quoteSnapshot,
                    stages: agreement.stageSnapshot,
                    package: agreement.packageSnapshot,
                  }} />
                </div>
              ) : <div className="cc-empty mt-3">No agreement recorded.</div>}
            </section>

            <section>
              <h3 className="font-display text-lg">Intervention flags</h3>
              <RecordList items={flags} emptyMessage="No intervention flags recorded." render={(flag, index) => (
                <>
                  <p className="text-sm">{text(pick(flag, ['reason', 'label', 'type'], 'Flag'))}</p>
                  <p className="mt-1 text-xs text-ink/70">{dateOf(pick(flag, ['createdAt'], null), true)}</p>
                </>
              )} />
            </section>
          </div>

          <section className="mt-8">
            <h3 className="font-display text-lg">Contact on WhatsApp</h3>
            <p className="mt-1 text-xs text-ink/70">
              Admin-only numbers. Edit the prefilled text before opening WhatsApp; nothing is sent from the platform.
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {project?.homeowner?.phone ? (
                <div className="rounded-sm border border-line bg-white p-4">
                  <p className="text-sm font-semibold">
                    Homeowner · {text(pick(project.homeowner, ['name'], '—'))}
                  </p>
                  <div className="mt-2">
                    <WhatsAppButton
                      editable
                      label="Message homeowner on WhatsApp"
                      message={`Hello ${project.homeowner.name || 'there'}, this is Continuous Craft about project ${text(pick(project, ['reference', 'title'], shortId(project.id)))}.`}
                      phone={project.homeowner.phone}
                    />
                  </div>
                </div>
              ) : null}
              {project?.contractor?.phone ? (
                <div className="rounded-sm border border-line bg-white p-4">
                  <p className="text-sm font-semibold">
                    Contractor · {text(pick(project.contractor, ['businessName'], '—'))}
                  </p>
                  <div className="mt-2">
                    <WhatsAppButton
                      editable
                      label="Message contractor on WhatsApp"
                      message={`Hello ${project.contractor.businessName || 'there'}, this is Continuous Craft about project ${text(pick(project, ['reference', 'title'], shortId(project.id)))}.`}
                      phone={project.contractor.phone}
                    />
                  </div>
                </div>
              ) : null}
              {!project?.homeowner?.phone && !project?.contractor?.phone ? (
                <div className="cc-empty">No contact number recorded for this project.</div>
              ) : null}
            </div>
          </section>

          <section className="mt-8">
            <h3 className="font-display text-lg">Milestones &amp; proof metadata</h3>
            <RecordList items={milestones} emptyMessage="No milestones recorded." render={(milestone, index) => (
              <>
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-semibold">{text(pick(milestone, ['title', 'name'], `Stage ${milestone.sequence || ''}`))}</p>
                  <Badge status={pick(milestone, ['status'], '')} />
                </div>
                <p className="mt-1 text-xs text-ink/70">{money(pick(milestone, ['amount'], null))} · {asList(milestone.proofs).length} proof file(s)</p>
                {asList(milestone.proofs).map((proof, proofIndex) => (
                  <p className="mt-1 text-xs text-ink/70" key={proof?.id || proofIndex}>
                    Proof {shortId(proof?.id)} · {text(pick(proof, ['caption'], 'No caption'))} · uploaded {dateOf(pick(proof, ['createdAt'], null), true)} ·{' '}
                    {text(pick(proof, ['approvalStatus', 'status'], '—'))}
                  </p>
                ))}
              </>
            )} />
          </section>

          <section className="mt-8">
            <h3 className="font-display text-lg">History</h3>
            <RecordList items={history} emptyMessage="No history recorded." render={(entry, index) => (
              <>
                <p className="text-sm">{text(pick(entry, ['description', 'action', 'title'], 'Status change'))}</p>
                <p className="mt-1 text-xs text-ink/70">{dateOf(pick(entry, ['createdAt', 'at'], null), true)}</p>
              </>
            )} />
          </section>
        </Panel>
      ) : <div className="cc-empty mt-6">Select a project to inspect its detail record.</div>}
    </div>
  );
}
