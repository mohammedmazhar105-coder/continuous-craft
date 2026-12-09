import { useCallback } from 'react';
import { api } from '../../api.js';
import { Panel, countOf, text, useResource } from '../../shared/DashboardUI.jsx';

const METRICS = [
  ['users', 'Users', 'users'],
  ['homeowners', 'Homeowners', 'users'],
  ['contractors', 'Contractors', 'users'],
  ['pendingContractorVerification', 'Contractor verification pending', 'verification'],
  ['activeProjects', 'Active projects', 'projectsOps'],
  ['projectsNeedingAttention', 'Projects needing attention', 'projectsOps'],
  ['openIssues', 'Open issues', 'issues'],
  ['pendingMilestoneApprovals', 'Pending milestone approvals', 'projectsOps'],
  ['paymentRecords', 'Payment records', 'finance'],
  ['outstandingProposedFees', 'Outstanding proposed fees', 'finance'],
];

/** Only DB-derived counts from /admin/dashboard are displayed. */
export default function AdminOverview({ onNavigate }) {
  const resource = useResource(useCallback(() => api('/admin/dashboard'), []));
  const data = resource.data || {};

  return (
    <div className="mt-8 space-y-6">
      <Panel
        title="Operations overview"
        description="Counts are read from the live database. No sample or estimated figures are shown."
        loading={resource.loading}
        error={resource.error}
        action={<button className="cc-btn-ghost text-xs" disabled={resource.loading} onClick={resource.reload} type="button">Refresh</button>}
      >
        <div className="cc-grid">
          {METRICS.map(([key, label, target]) => (
            <button className="cc-stat text-left" key={key} onClick={() => onNavigate?.(target)} type="button">
              <span className="text-xs text-ink/70">{label}</span>
              <span className="cc-stat-value">{text(countOf(data[key]))}</span>
              <span className="mt-1 block text-xs text-secondary">Open {target.replace('Ops', '')} →</span>
            </button>
          ))}
        </div>
        <p className="cc-note mt-6">
          Proposed fees are commercial terms subject to validation. Payment records are references to recorded money events,
          not funds collected by Continuous Craft.
        </p>
      </Panel>
    </div>
  );
}
