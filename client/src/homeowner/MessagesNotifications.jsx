import { useCallback, useEffect, useState } from 'react';
import { api, apiJson } from '../api.js';
import { Badge, DataState, Field, Notice, Panel, Pagination, RecordList, dateOf, pick, shortId, text, useResource } from '../shared/DashboardUI.jsx';
import { useSavedContractors } from './SavedContractors.jsx';

function basePathFor(role) {
  return role === 'contractor' ? '/contractor' : '/homeowner';
}

function threadSubject(thread) {
  return text(pick(thread, ['subject', 'title'], pick(thread?.contractor, ['businessName'], `Thread ${shortId(thread?.id)}`)));
}

function messagesOf(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  return payload.messages || payload.items || payload.thread?.messages || [];
}

function StartThreadPanel({ onCreated }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [newThread, setNewThread] = useState({ contractorId: '', subject: '', body: '' });
  const saved = useSavedContractors();

  async function startThread(event) {
    event.preventDefault();
    if (!newThread.contractorId.trim() || !newThread.body.trim()) {
      setError('Enter the public contractor profile id and a message.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiJson('/homeowner/messages', 'POST', {
        contractorId: newThread.contractorId.trim(),
        subject: newThread.subject.trim(),
        body: newThread.body.trim(),
      });
      setNewThread({ contractorId: '', subject: '', body: '' });
      setNotice('Thread created.');
      await onCreated?.();
    } catch (err) {
      setError(err.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Start a thread" description="Use the public contractor profile id (the same id shown in the contractor directory).">
      <Notice error={error} notice={notice} />
      <form className="space-y-4" onSubmit={startThread}>
        <Field label="Public contractor profile id" hint="We resolve this profile id to the linked user account on the server.">
          <input className="cc-input" value={newThread.contractorId} onChange={(event) => setNewThread({ ...newThread, contractorId: event.target.value })} placeholder="Contractor profile id" />
        </Field>
        {saved.ids.length ? (
          <Field label="Or choose a saved contractor">
            <select className="cc-input" value="" onChange={(event) => setNewThread({ ...newThread, contractorId: event.target.value })}>
              <option value="">Select a saved contractor</option>
              {saved.ids.map((id) => <option key={id} value={id}>{shortId(id)}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="Subject"><input className="cc-input" value={newThread.subject} onChange={(event) => setNewThread({ ...newThread, subject: event.target.value })} /></Field>
        <Field label="Message"><textarea className="cc-input" rows="3" value={newThread.body} onChange={(event) => setNewThread({ ...newThread, body: event.target.value })} /></Field>
        <button className="cc-btn-primary" disabled={busy} type="submit">Start thread</button>
      </form>
    </Panel>
  );
}

export function MessagesPanel({ role = 'homeowner', initialThreadId = '', onSelectThread }) {
  const base = basePathFor(role);
  const [selected, setSelected] = useState(initialThreadId || '');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');

  useEffect(() => {
    if (initialThreadId) setSelected(initialThreadId);
  }, [initialThreadId]);

  const threads = useResource(useCallback(() => api(`${base}/messages`), [base]));
  const detail = useResource(
    useCallback(() => (selected ? api(`${base}/messages/${selected}`) : Promise.resolve(null)), [base, selected])
  );

  const threadRows = Array.isArray(threads.data) ? threads.data : (threads.data?.threads || threads.data?.items || []);
  const detailData = detail.data || {};
  const thread = detailData.thread || detailData;
  const messages = messagesOf(detailData);
  const activeThreadId = pick(thread, ['id'], selected);

  function selectThread(id) {
    setSelected(id);
    onSelectThread?.(id);
  }

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (success) setNotice(success);
      await Promise.all([threads.reload(), detail.reload()]);
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(event) {
    event.preventDefault();
    if (!reply.trim() || !selected) return;
    const ok = await run(() => apiJson(`${base}/messages/${selected}`, 'POST', { body: reply.trim() }), 'Reply sent.');
    if (ok) setReply('');
  }

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[320px_1fr]">
      <Notice error={error} notice={notice} />
      <Panel title="Threads" loading={threads.loading} error={threads.error} empty={threadRows.length === 0} emptyMessage="No message threads yet.">
        <ul className="space-y-2">
          {threadRows.map((item, index) => (
            <li key={item?.id || index}>
              <button
                className={`w-full rounded-sm border p-3 text-left ${selected === item?.id ? 'border-secondary bg-secondary-container/30' : 'border-outline-variant bg-surface-container-lowest'}`}
                onClick={() => selectThread(item.id)}
                type="button"
              >
                <span className="block text-sm font-semibold">{threadSubject(item)}</span>
                <span className="mt-1 block text-xs text-ink/70">{dateOf(pick(item, ['lastMessageAt', 'updatedAt'], null), true)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="space-y-6">
        <Panel
          title="Conversation"
          description={role === 'contractor' ? 'Private messages with the homeowner linked to your project.' : 'Private messages with the contractor linked to your project.'}
          loading={detail.loading}
          error={detail.error}
          empty={!selected}
          emptyMessage="Select a thread to read its history."
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">{threadSubject({ ...thread, id: activeThreadId })}</p>
            {activeThreadId ? (
              <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => run(() => apiJson(`${base}/messages/${activeThreadId}/read`, 'POST', {}), 'Thread marked as read.')} type="button">
                Mark as read
              </button>
            ) : null}
          </div>
          <RecordList items={messages} emptyMessage="No messages in this thread yet." render={(message, index) => (
            <>
              <p className="text-sm"><strong>{text(pick(message, ['senderName', 'senderRole', 'sender'], 'Participant'))}:</strong> {text(pick(message, ['body', 'message', 'text'], '—'))}</p>
              <p className="mt-1 text-xs text-ink/70">{dateOf(pick(message, ['createdAt', 'at'], null), true)}</p>
            </>
          )} />
          <form className="mt-4 space-y-3 border-t border-outline-variant pt-4" onSubmit={sendReply}>
            <Field label="Reply">
              <textarea aria-label="Reply" className="cc-input" rows="3" value={reply} onChange={(event) => setReply(event.target.value)} />
            </Field>
            <button className="cc-btn-primary" disabled={busy || !reply.trim() || !selected} type="submit">Send reply</button>
          </form>
        </Panel>

        {role === 'homeowner' ? <StartThreadPanel onCreated={threads.reload} /> : null}
      </div>
    </div>
  );
}

function preferencesFrom(payload) {
  if (!payload) return {};
  if (Array.isArray(payload)) return Object.fromEntries(payload.map((item) => [item.key || item.type, Boolean(item.enabled ?? item.value)]));
  return payload.preferences || payload.settings || payload;
}

export function NotificationsPanel({ role = 'homeowner', onNavigate }) {
  const base = basePathFor(role);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState(null);
  const [page, setPage] = useState(1);

  const resource = useResource(
    useCallback(() => api(`${base}/notifications${page > 1 ? `?page=${page}` : ''}`), [base, page])
  );
  const preferences = useResource(useCallback(async () => {
    const data = await api(`${base}/notifications/preferences`);
    const value = preferencesFrom(data);
    setPrefs(value);
    return value;
  }, [base]));

  const items = Array.isArray(resource.data) ? resource.data : (resource.data?.items || []);
  const unread = resource.data?.unreadCount ?? items.filter((item) => !item?.read && !item?.readAt).length;

  async function run(action, success) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (success) setNotice(success);
      resource.reload();
      return true;
    } catch (err) {
      setError(err.message || 'Request failed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function savePreferences(event) {
    event.preventDefault();
    await run(
      () => apiJson(`${base}/notifications/preferences`, 'PUT', { preferences: prefs || {} }),
      'Notification preferences saved.'
    );
  }

  function linkFor(item) {
    const target = pick(item, ['link', 'actionUrl', 'url'], '');
    if (typeof target === 'string' && target.startsWith(`${base}/`)) return target;
    return null;
  }

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
      <Notice error={error} notice={notice} />
      <Panel title="Notifications" description={`Unread: ${Number.isFinite(Number(unread)) ? Number(unread) : 0}. Notifications are in-app only.`} loading={resource.loading} error={resource.error} empty={items.length === 0} emptyMessage="No notifications yet.">
        <div className="mb-4 flex flex-wrap gap-2">
          <button className="cc-btn-ghost text-xs" disabled={busy || !items.length} onClick={() => run(() => apiJson(`${base}/notifications/read-all`, 'POST', {}), 'All notifications marked as read.')} type="button">
            Mark all as read
          </button>
        </div>
        <ul className="space-y-3">
          {items.map((item, index) => {
            const isRead = Boolean(item?.read || item?.readAt);
            const href = linkFor(item);
            return (
              <li className="cc-record" key={item?.id || index}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{text(pick(item, ['title', 'message', 'body'], 'Notification'))}</p>
                    <p className="mt-1 text-xs text-ink/70">{dateOf(pick(item, ['createdAt'], null), true)}</p>
                  </div>
                  <Badge status={isRead ? 'read' : 'unread'} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {!isRead ? (
                    <button className="cc-btn-ghost text-xs" disabled={busy} onClick={() => run(() => apiJson(`${base}/notifications/${item.id}/read`, 'POST', {}), 'Notification marked as read.')} type="button">
                      Mark as read
                    </button>
                  ) : null}
                  {href ? (
                    <button className="cc-btn-ghost text-xs" onClick={() => onNavigate?.(href)} type="button">Open linked action</button>
                  ) : null}
                  {item?.projectId ? (
                    <button className="cc-btn-ghost text-xs" onClick={() => onNavigate?.('projectsWorkspace', { projectId: item.projectId })} type="button">Open project</button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        <Pagination loading={resource.loading} onPageChange={setPage} pagination={resource.data?.pagination} />
        <p className="cc-note mt-4">Notifications are in-app only. No WhatsApp, SMS or email delivery is claimed.</p>
      </Panel>

      <Panel title="Preferences" description="In-app notification choices." loading={preferences.loading} error={preferences.error}>
        <DataState loading={false} error="">
          {prefs && Object.keys(prefs).length ? (
            <form className="space-y-3" onSubmit={savePreferences}>
              {Object.entries(prefs).map(([key, value]) => (
                <label className="flex items-center justify-between gap-3 text-sm" key={key}>
                  <span>{key.replaceAll('_', ' ')}</span>
                  <input
                    aria-label={`${key} preference`}
                    checked={Boolean(value)}
                    onChange={(event) => setPrefs({ ...prefs, [key]: event.target.checked })}
                    type="checkbox"
                  />
                </label>
              ))}
              <button className="cc-btn-primary" disabled={busy} type="submit">Save preferences</button>
            </form>
          ) : <div className="cc-empty">No preferences are configured for this account.</div>}
        </DataState>
      </Panel>
    </div>
  );
}
