import { useCallback, useState } from 'react';
import { api, apiJson } from '../../api.js';
import {
  Badge,
  Field,
  Notice,
  Panel,
  Pagination,
  RecordList,
  asList,
  dateOf,
  pick,
  shortId,
  text,
  useResource,
} from '../../shared/DashboardUI.jsx';

function query(role, status, search, page) {
  const params = new URLSearchParams();
  if (role && role !== 'all') params.set('role', role);
  if (status && status !== 'all') params.set('status', status);
  if (search.trim()) params.set('search', search.trim());
  if (page > 1) params.set('page', String(page));
  const value = params.toString();
  return value ? `?${value}` : '';
}

/** User detail is rendered from an explicit allowlist; passwordHash is never displayed. */
export default function AdminUsers() {
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [statusForm, setStatusForm] = useState({ status: 'active', reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState('');

  const users = useResource(useCallback(() => api(`/admin/users${query(role, status, search, page)}`), [role, status, search, page]));

  function openUser(id) {
    setSelectedId(id);
    setTemporaryPassword('');
    setResetReason('');
  }

  async function resetPassword(event) {
    event.preventDefault();
    if (!selectedId) return;
    setResetBusy(true);
    setError('');
    setNotice('');
    setTemporaryPassword('');
    try {
      const result = await apiJson(`/admin/users/${selectedId}/reset-password`, 'POST', {
        reason: resetReason.trim(),
      });
      setTemporaryPassword(result.temporaryPassword);
      setResetReason('');
      setNotice('A temporary password was issued. It will not be shown again.');
      await Promise.all([users.reload(), detail.reload()]);
    } catch (err) {
      setError(err.message || 'Request failed.');
    } finally {
      setResetBusy(false);
    }
  }
  const detail = useResource(
    useCallback(() => (selectedId ? api(`/admin/users/${selectedId}`) : Promise.resolve(null)), [selectedId])
  );

  const rows = asList(users.data?.users || users.data?.items || users.data);
  const detailData = detail.data || {};
  const user = detailData.user || detailData;
  const activity = asList(detailData.activity || detailData.activities || user?.activity);
  const permissions = asList(user?.permissions || user?.roles);

  async function updateStatus(event) {
    event.preventDefault();
    if (!selectedId || !statusForm.reason.trim()) {
      setError('A reason is required for account status changes.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiJson(`/admin/users/${selectedId}/status`, 'POST', {
        status: statusForm.status,
        reason: statusForm.reason.trim(),
      });
      setNotice(`Account status updated to ${statusForm.status}.`);
      setStatusForm({ status: statusForm.status, reason: '' });
      await Promise.all([users.reload(), detail.reload()]);
    } catch (err) {
      setError(err.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 space-y-6">
      <Notice error={error} notice={notice} />
      <Panel title="User management" description="Search and filter accounts. Sensitive fields such as password hashes are never displayed." loading={users.loading} error={users.error} empty={rows.length === 0} emptyMessage="No users match these filters.">
        <div className="cc-toolbar">
          <Field label="Role">
            <select aria-label="User role filter" className="cc-input" value={role} onChange={(event) => { setRole(event.target.value); setPage(1); }}>
              <option value="all">All roles</option>
              <option value="homeowner">Homeowner</option>
              <option value="contractor">Contractor</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <Field label="Status">
            <select aria-label="User status filter" className="cc-input" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="pending">Pending</option>
            </select>
          </Field>
          <Field label="Search">
            <input aria-label="Search users" className="cc-input" type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Name or email" />
          </Field>
        </div>
        <div className="cc-table-wrap mt-4">
          <table className="cc-table">
            <thead>
              <tr><th>User</th><th>Role</th><th>Status</th><th>Created</th><th>Action</th></tr>
            </thead>
            <tbody>
              {rows.map((item, index) => (
                <tr key={item?.id || index}>
                  <td>
                    <p className="font-semibold">{text(pick(item, ['name', 'email'], shortId(item?.id)))}</p>
                    <p className="text-xs text-ink/70">{text(pick(item, ['email'], '—'))}</p>
                  </td>
                  <td>{text(pick(item, ['role'], '—'))}</td>
                  <td><Badge status={pick(item, ['status'], '')} /></td>
                  <td>{dateOf(pick(item, ['createdAt'], null))}</td>
                  <td>
                    <button className="text-xs font-semibold text-secondary" onClick={() => openUser(item.id)} type="button">Open</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination loading={users.loading} onPageChange={setPage} pagination={users.data?.pagination} />
      </Panel>

      {selectedId ? (
        <>
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Panel title="Account details" loading={detail.loading} error={detail.error}>
            <dl className="cc-facts text-sm">
              <div><dt className="text-xs text-ink/70">Name</dt><dd>{text(pick(user, ['name'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Email</dt><dd>{text(pick(user, ['email'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Phone</dt><dd>{text(pick(user, ['phone'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Role</dt><dd>{text(pick(user, ['role'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Status</dt><dd><Badge status={pick(user, ['status'], '')} /></dd></div>
              <div><dt className="text-xs text-ink/70">Associated contractor</dt><dd>{text(pick(user, ['contractorId', 'contractor?.id'], '—'))}</dd></div>
              <div><dt className="text-xs text-ink/70">Last seen</dt><dd>{dateOf(pick(user, ['lastLoginAt', 'lastSeenAt'], null), true)}</dd></div>
              <div><dt className="text-xs text-ink/70">Permissions / roles</dt><dd>{permissions.length ? permissions.map((item) => text(item)).join(', ') : '—'}</dd></div>
            </dl>
            <p className="cc-note mt-4">Permissions are checked on the server for every API request. This view is display only.</p>
            <div className="mt-6">
              <h3 className="font-display text-lg">Associated activity</h3>
              <RecordList items={activity} emptyMessage="No associated activity recorded." render={(entry, index) => (
                <>
                  <p className="text-sm">{text(pick(entry, ['description', 'action', 'title'], 'Activity'))}</p>
                  <p className="mt-1 text-xs text-ink/70">{dateOf(pick(entry, ['createdAt', 'at'], null), true)}</p>
                </>
              )} />
            </div>
          </Panel>

          <Panel title="Account status" description="Suspend or restore an account with a recorded reason.">
            <form className="space-y-4" onSubmit={updateStatus}>
              <Field label="Status">
                <select aria-label="New account status" className="cc-input" value={statusForm.status} onChange={(event) => setStatusForm({ ...statusForm, status: event.target.value })}>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </Field>
              <Field label="Reason">
                <textarea aria-label="Status change reason" className="cc-input" rows="3" value={statusForm.reason} onChange={(event) => setStatusForm({ ...statusForm, reason: event.target.value })} />
              </Field>
              <button className="cc-btn-primary" disabled={busy} type="submit">Update status</button>
            </form>
          </Panel>
        </div>

        <Panel
          title="Reset password"
          description="Issues a one-time temporary password, revokes existing sessions and forces a change at next sign-in."
        >
          <form className="max-w-md space-y-4" onSubmit={resetPassword}>
            <Field label="Reason" hint="Recorded in the audit log. The password itself is never stored or logged.">
              <textarea
                aria-label="Password reset reason"
                className="cc-input"
                onChange={(event) => setResetReason(event.target.value)}
                rows="3"
                value={resetReason}
              />
            </Field>
            <button className="cc-btn-primary" disabled={resetBusy} type="submit">
              {resetBusy ? 'Resetting…' : 'Reset password'}
            </button>
          </form>
          {temporaryPassword ? (
            <div className="mt-5 rounded-sm border border-brass/40 bg-brass/5 p-4 text-sm">
              <p className="font-semibold">Temporary password — shown once</p>
              <p className="mt-2 break-all font-mono text-base">{temporaryPassword}</p>
              <p className="mt-2 text-xs text-ink/70">
                Share it with the account holder through a secure channel. They must change it before continuing.
              </p>
            </div>
          ) : null}
        </Panel>
        </>
      ) : <div className="cc-empty mt-6">Select a user to see account details and activity.</div>}
    </div>
  );
}
