import { useCallback, useEffect, useState } from 'react';
import { api, apiJson, PASSWORD_CHANGE_EVENT } from '../api.js';
import {
  validateEmail,
  validateIndianMobile,
  validateUdyamNumber,
  validateUpiId,
} from '../shared/validation.js';
import AdminWork from './AdminWork.jsx';
import ContractorWork from './ContractorWork.jsx';
import ContractorPayments from './ContractorPayments.jsx';
import { AdminProjects, ContractorProjects } from '../phase5/Phase5Panels.jsx';
import AdminOverview from './admin/AdminOverview.jsx';
import AdminVerification from './admin/AdminVerification.jsx';
import AdminUsers from './admin/AdminUsers.jsx';
import AdminProjectsOps from './admin/AdminProjectsOps.jsx';
import AdminFinance from './admin/AdminFinance.jsx';
import AdminIssues from './admin/AdminIssues.jsx';
import AdminSettings from './admin/AdminSettings.jsx';
import AdminReviews from './admin/AdminReviews.jsx';
import { AuditLogsPanel, ReportsPanel } from './admin/AdminAuditReports.jsx';
import { MessagesPanel, NotificationsPanel } from '../homeowner/MessagesNotifications.jsx';
import { ChangePasswordPanel, ChangePasswordScreen } from '../shared/ChangePasswordPanel.jsx';
import WhatsAppButton from '../shared/WhatsAppButton.jsx';
import {
  adminTabFromPath,
  contractorTabFromPath,
  messageIdFromPath,
  reviewIdFromPath,
} from './consoleNavigation.js';

const emptyContractor = {
  businessName: '',
  areasServed: '',
  specialities: '',
  yearsWorking: 0,
  teamSize: 0,
  verificationLevel: 0,
  status: 'inactive',
  phone: '',
  upiId: '',
  udyamNumber: '',
  idProofUrl: '',
  references: '',
  adminNotes: '',
};

const emptyPackage = {
  contractor: '',
  name: '',
  category: '',
  level: 'standard',
  materials: '',
  exclusions: '',
  warranty: '',
  priceBasis: '',
  amount: 0,
};

const emptyUser = { contractorId: '', email: '', password: '', name: '' };

const STATUS_STYLES = {
  draft: 'bg-limestone text-ink/70',
  pending: 'bg-brass/15 text-brass',
  approved: 'bg-forest/15 text-forest',
  rejected: 'bg-red-100 text-red-800',
  paused: 'bg-ink/10 text-ink/70',
};

function Badge({ status }) {
  return (
    <span className={`rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${STATUS_STYLES[status] || 'bg-limestone text-ink/70'}`}>
      {status}
    </span>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="cc-label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-ink/70">{hint}</span> : null}
    </label>
  );
}

function FieldError({ message }) {
  return message ? <span className="mt-1 block text-xs text-red-700">{message}</span> : null;
}

function EmptyState({ children }) {
  return (
    <div className="rounded-sm border border-dashed border-line bg-white/60 px-4 py-10 text-center text-sm text-ink/70">
      {children}
    </div>
  );
}

function Notice({ error, notice }) {
  return (
    <>
      {error ? <p className="mt-6 rounded-sm bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {notice ? (
        <p className="mt-6 rounded-sm bg-forest/10 px-4 py-3 text-sm text-forest">{notice}</p>
      ) : null}
    </>
  );
}

function Tabs({ tabs, tab, setTab }) {
  return (
    <nav className="mt-6 flex flex-wrap gap-2">
      {tabs.map(({ key, label }) => (
        <button
          className={`cc-btn ${tab === key ? 'bg-forest text-white' : 'border border-line bg-white text-ink'}`}
          key={key}
          onClick={() => setTab(key)}
          type="button"
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const emailError = email ? validateEmail(email) : '';

  async function submit(event) {
    event.preventDefault();
    if (emailError) {
      setError(emailError);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await apiJson('/auth/login', 'POST', { email, password });
      await onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-md">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Continuous Craft</p>
        <h1 className="mt-3 font-display text-4xl text-ink">Sign in</h1>
        <p className="mt-2 text-sm text-ink/70">Admin and contractor access.</p>
        <form className="cc-card mt-8 space-y-5 p-6" onSubmit={submit}>
          <Field label="Email">
            <input aria-invalid={Boolean(emailError)} className="cc-input" onChange={(e) => setEmail(e.target.value)} required type="email" value={email} />
            <FieldError message={emailError} />
          </Field>
          <Field label="Password">
            <input className="cc-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <button className="cc-btn-primary w-full" disabled={busy} type="submit">
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}

function Header({ session, logout, label }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Continuous Craft</p>
        <h1 className="mt-2 font-display text-4xl text-ink">{label}</h1>
        <p className="mt-1 text-sm text-ink/70">
          {session.email} · Milestone payments are paid to Continuous Craft and released by admin record.
        </p>
      </div>
      <button className="cc-btn-ghost" onClick={logout} type="button">Sign out</button>
    </header>
  );
}

function PhotoForm({ onSubmit, disabled, photoForm, setPhotoForm }) {
  return (
    <form className="grid gap-5 sm:grid-cols-2" onSubmit={onSubmit}>
      <Field label="Kind">
        <select
          className="cc-input"
          value={photoForm.kind}
          onChange={(e) => setPhotoForm((current) => ({ ...current, kind: e.target.value }))}
        >
          <option value="portfolio">Portfolio</option>
          <option value="material">Material</option>
          <option value="proof">Stage proof</option>
          <option value="id">ID proof (private)</option>
        </select>
      </Field>
      <Field label="Caption">
        <input
          className="cc-input"
          value={photoForm.caption}
          onChange={(e) => setPhotoForm((current) => ({ ...current, caption: e.target.value }))}
        />
      </Field>
      <Field label="Photo file" hint="JPG, PNG or WebP. Maximum 5 MB. Resized to 1600px WebP.">
        <input
          className="cc-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setPhotoForm((current) => ({ ...current, file: e.target.files?.[0] || null }))}
        />
      </Field>
      <div className="flex items-end">
        <button className="cc-btn-primary w-full" disabled={disabled} type="submit">Upload photo</button>
      </div>
    </form>
  );
}

function PhotoList({ photos }) {
  if (photos.length === 0) return <EmptyState>No photos uploaded</EmptyState>;
  return (
    <ul className="grid gap-4 sm:grid-cols-3">
      {photos.map((photo) => (
        <li className="overflow-hidden rounded-sm border border-line bg-white" key={photo.id}>
          {photo.url ? (
            <img alt={photo.caption || 'Uploaded photo'} className="h-36 w-full object-cover" src={photo.url} />
          ) : (
            <div className="flex h-36 items-center justify-center bg-limestone text-xs text-ink/70">Private ID proof stored</div>
          )}
          <div className="space-y-1 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">{photo.kind}</p>
              <Badge status={photo.approvalStatus} />
            </div>
            <p className="text-xs text-ink/70">{photo.caption || 'No caption'}</p>
            {photo.rejectionReason ? <p className="text-xs text-red-700">{photo.rejectionReason}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function PackageList({ packages, onEdit }) {
  if (packages.length === 0) return <EmptyState>No packages yet</EmptyState>;
  return (
    <ul className="divide-y divide-line rounded-sm border border-line bg-white">
      {packages.map((pkg) => (
        <li className="flex items-center justify-between gap-4 px-4 py-3" key={pkg.id}>
          <div>
            <p className="text-sm font-semibold">{pkg.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink/70">
              <span>{pkg.category} · {pkg.level}</span>
              <Badge status={pkg.approvalStatus} />
              {pkg.hasLiveVersion ? <span>live version available</span> : null}
            </div>
            {pkg.rejectionReason ? <p className="mt-1 text-xs text-red-700">{pkg.rejectionReason}</p> : null}
          </div>
          {onEdit ? (
            <button className="text-xs font-semibold text-forest" onClick={() => onEdit(pkg)} type="button">Edit</button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function AdminApp({ session, logout, onSessionChanged }) {
  const initialPath = window.location.pathname || '/';
  const [tab, setTab] = useState(() => adminTabFromPath(initialPath));
  const [linkedReviewId] = useState(() => reviewIdFromPath(initialPath));
  const operationTabs = ['overview', 'verification', 'users', 'projectsOps', 'finance', 'issues', 'reviews', 'settings', 'audit', 'reports', 'account'];

  const [contractors, setContractors] = useState([]);
  const [packages, setPackages] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [queue, setQueue] = useState([]);
  const [contractorForm, setContractorForm] = useState(emptyContractor);
  const [packageForm, setPackageForm] = useState(emptyPackage);
  const [photoForm, setPhotoForm] = useState({ kind: 'portfolio', caption: '', file: null });
  const [userForm, setUserForm] = useState(emptyUser);
  const [editingContractorId, setEditingContractorId] = useState(null);
  const [editingPackageId, setEditingPackageId] = useState(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const contractorPhoneError = contractorForm.phone
    ? validateIndianMobile(contractorForm.phone, { required: false })
    : '';
  const contractorUpiError = contractorForm.upiId
    ? validateUpiId(contractorForm.upiId, { required: false })
    : '';
  const contractorUdyamError = contractorForm.udyamNumber
    ? validateUdyamNumber(contractorForm.udyamNumber, { required: false })
    : '';
  const userEmailError = userForm.email ? validateEmail(userForm.email) : '';

  const loadContractors = useCallback(async () => {
    try {
      const data = await api('/admin/contractors');
      setContractors(data.contractors);
      return data.contractors;
    } catch (err) {
      setError(err.message);
      return [];
    }
  }, []);

  const loadPackages = useCallback(async (contractorId) => {
    if (!contractorId) return setPackages([]);
    try {
      const data = await api(`/admin/packages?contractor=${contractorId}`);
      setPackages(data.packages);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const loadPhotos = useCallback(async (contractorId) => {
    if (!contractorId) return setPhotos([]);
    try {
      const data = await api(`/admin/contractors/${contractorId}/photos`);
      setPhotos(data.photos);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const loadQueue = useCallback(async () => {
    try {
      const data = await api('/admin/approval-queue');
      setQueue(data.items);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadContractors();
    loadQueue();
  }, [loadContractors, loadQueue]);

  useEffect(() => {
    loadPackages(contractorForm.id || '');
    loadPhotos(contractorForm.id || '');
  }, [contractorForm.id, loadPackages, loadPhotos]);

  function setContractorField(key, value) {
    setContractorForm((current) => ({ ...current, [key]: value }));
  }
  function setPackageField(key, value) {
    setPackageForm((current) => ({ ...current, [key]: value }));
  }

  function selectContractor(contractor) {
    setEditingContractorId(contractor.id);
    setContractorForm({
      ...emptyContractor,
      ...contractor,
      areasServed: (contractor.areasServed || []).join(', '),
      specialities: (contractor.specialities || []).join(', '),
      references: (contractor.references || []).join(', '),
    });
    setPackageForm({ ...emptyPackage, contractor: contractor.id });
    setUserForm({ ...emptyUser, contractorId: contractor.id });
    setError('');
    setNotice('');
  }

  async function saveContractor(event) {
    event.preventDefault();
    const message = contractorPhoneError || contractorUpiError || contractorUdyamError;
    if (message) {
      setError(message);
      return;
    }
    setError('');
    setNotice('');
    const { id, createdAt, updatedAt, approvalStatus, submittedAt, reviewedAt, rejectionReason, hasLiveVersion, ...rest } = contractorForm;
    const payload = {
      ...rest,
      areasServed: rest.areasServed.split(',').map((v) => v.trim()).filter(Boolean),
      specialities: rest.specialities.split(',').map((v) => v.trim()).filter(Boolean),
      references: rest.references.split(',').map((v) => v.trim()).filter(Boolean),
      yearsWorking: Number(rest.yearsWorking),
      teamSize: Number(rest.teamSize),
      verificationLevel: Number(rest.verificationLevel),
    };
    try {
      const path = editingContractorId ? `/admin/contractors/${editingContractorId}` : '/admin/contractors';
      const result = await apiJson(path, editingContractorId ? 'PUT' : 'POST', payload);
      await loadContractors();
      await loadQueue();
      selectContractor(result.contractor);
      setNotice('Contractor submitted. It stays pending until approved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function savePackage(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    const { id, createdAt, updatedAt, approvalStatus, submittedAt, reviewedAt, rejectionReason, hasLiveVersion, ...rest } = packageForm;
    const payload = {
      ...rest,
      contractor: rest.contractor || contractorForm.id,
      materials: rest.materials.split(',').map((v) => v.trim()).filter(Boolean),
      exclusions: rest.exclusions.split(',').map((v) => v.trim()).filter(Boolean),
      amount: Number(rest.amount),
    };
    try {
      const path = editingPackageId ? `/admin/packages/${editingPackageId}` : '/admin/packages';
      await apiJson(path, editingPackageId ? 'PUT' : 'POST', payload);
      setEditingPackageId(null);
      setPackageForm({ ...emptyPackage, contractor: contractorForm.id });
      await loadPackages(contractorForm.id);
      await loadQueue();
      setNotice('Package submitted. It stays pending until approved.');
    } catch (err) {
      setError(err.message);
    }
  }

  function editPackage(pkg) {
    setEditingPackageId(pkg.id);
    setPackageForm({
      contractor: pkg.contractor,
      name: pkg.name,
      category: pkg.category,
      level: pkg.level,
      materials: (pkg.materials || []).join(', '),
      exclusions: (pkg.exclusions || []).join(', '),
      warranty: pkg.warranty || '',
      priceBasis: pkg.priceBasis || '',
      amount: pkg.amount || 0,
    });
  }

  async function uploadPhoto(event) {
    event.preventDefault();
    if (!photoForm.file || !contractorForm.id) {
      setError('Choose a contractor and a photo first.');
      return;
    }
    setError('');
    setNotice('');
    const formData = new FormData();
    formData.append('kind', photoForm.kind);
    formData.append('caption', photoForm.caption);
    formData.append('photo', photoForm.file);
    try {
      await api(`/admin/contractors/${contractorForm.id}/photos`, { method: 'POST', body: formData });
      setPhotoForm({ kind: 'portfolio', caption: '', file: null });
      event.target.reset();
      await loadPhotos(contractorForm.id);
      await loadQueue();
      setNotice('Photo submitted. It stays pending until approved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function createLogin(event) {
    event.preventDefault();
    if (userEmailError) {
      setError(userEmailError);
      return;
    }
    setError('');
    setNotice('');
    try {
      await apiJson('/admin/contractor-users', 'POST', userForm);
      setUserForm(emptyUser);
      setNotice('Contractor login created. Share the credentials securely.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function decide(item, decision) {
    setError('');
    setNotice('');
    try {
      await apiJson(`/admin/approvals/${item.type}/${item.id}`, 'POST', {
        decision,
        reason: decisionReason,
      });
      setDecisionReason('');
      setHistory(null);
      await loadQueue();
      await loadContractors();
      await loadPackages(contractorForm.id || '');
      await loadPhotos(contractorForm.id || '');
      setNotice(`${item.type} ${decision}ed.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function showHistory(item) {
    try {
      const data = await api(`/admin/approvals/${item.type}/${item.id}/history`);
      setHistory({ item, entries: data.history });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10">
      <Header session={session} logout={logout} label="Admin" />
      <Tabs
        tab={tab}
        setTab={setTab}
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'verification', label: 'Verification' },
          { key: 'users', label: 'Users' },
          { key: 'projectsOps', label: 'Projects' },
          { key: 'finance', label: 'Payments & fees' },
          { key: 'issues', label: 'Issues & disputes' },
          { key: 'reviews', label: 'Review moderation' },
          { key: 'settings', label: 'Settings' },
          { key: 'audit', label: 'Audit logs' },
          { key: 'reports', label: 'Reports' },
          { key: 'account', label: 'Account' },
          { key: 'contractors', label: 'Contractors' },
          { key: 'packages', label: 'Packages' },
          { key: 'photos', label: 'Photos' },
          { key: 'approvals', label: `Approvals${queue.length ? ` (${queue.length})` : ''}` },
          { key: 'workflow', label: 'Briefs & quotes' },
          { key: 'projects', label: 'Projects & issues' },
        ]}
      />
      <Notice error={error} notice={notice} />

      {tab === 'overview' ? <AdminOverview onNavigate={setTab} /> : null}
      {tab === 'verification' ? <AdminVerification /> : null}
      {tab === 'users' ? <AdminUsers /> : null}
      {tab === 'projectsOps' ? <AdminProjectsOps /> : null}
      {tab === 'finance' ? <AdminFinance /> : null}
      {tab === 'issues' ? <AdminIssues /> : null}
      {tab === 'reviews' ? <AdminReviews selectedId={linkedReviewId} /> : null}
      {tab === 'settings' ? <AdminSettings /> : null}
      {tab === 'audit' ? <AuditLogsPanel /> : null}
      {tab === 'reports' ? <ReportsPanel /> : null}
      {tab === 'account' ? (
        <div className="mt-8 max-w-xl">
          <ChangePasswordPanel onChanged={onSessionChanged} logout={logout} />
        </div>
      ) : null}
      {tab === 'workflow' ? <AdminWork /> : null}
      {tab === 'projects' ? <AdminProjects /> : null}

      {!operationTabs.includes(tab) ? (<div className="mt-8 grid gap-8 lg:grid-cols-[300px_1fr]">
        <aside className="space-y-6">
          <div className="cc-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl">Contractors</h2>
              <button
                className="text-xs font-semibold text-forest"
                onClick={() => { setEditingContractorId(null); setContractorForm(emptyContractor); }}
                type="button"
              >
                New
              </button>
            </div>
            {contractors.length === 0 ? (
              <div className="mt-4"><EmptyState>No contractors yet</EmptyState></div>
            ) : (
              <ul className="mt-4 space-y-2">
                {contractors.map((contractor) => (
                  <li key={contractor.id}>
                    <button
                      className={`w-full rounded-sm border px-3 py-3 text-left ${contractorForm.id === contractor.id ? 'border-forest bg-forest/5' : 'border-line bg-white hover:border-forest/50'}`}
                      onClick={() => selectContractor(contractor)}
                      type="button"
                    >
                      <span className="block text-sm font-semibold">{contractor.businessName}</span>
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink/70">
                        <Badge status={contractor.approvalStatus} />
                        Level {contractor.verificationLevel} · {contractor.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {tab === 'contractors' && contractorForm.id ? (
            <form className="cc-card space-y-4 p-4" onSubmit={createLogin}>
              <h3 className="font-display text-lg">Contractor login</h3>
              <Field label="Email">
                <input aria-invalid={Boolean(userEmailError)} className="cc-input" onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} required type="email" value={userForm.email} />
                <FieldError message={userEmailError} />
              </Field>
              <Field label="Temporary password">
                <input className="cc-input" type="password" minLength="8" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} required />
              </Field>
              <Field label="Name">
                <input className="cc-input" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} />
              </Field>
              <button className="cc-btn-ghost w-full" type="submit">Create login</button>
            </form>
          ) : null}
        </aside>

        <section className="cc-card p-6">
          {tab === 'contractors' ? (
            <form onSubmit={saveContractor} className="space-y-6">
              <div>
                <h2 className="font-display text-2xl">{editingContractorId ? 'Edit contractor' : 'New contractor'}</h2>
                <p className="mt-1 text-xs text-ink/70">
                  Every change returns to pending. The approved version stays live until approval.
                </p>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Business name">
                  <input className="cc-input" value={contractorForm.businessName} onChange={(e) => setContractorField('businessName', e.target.value)} required />
                </Field>
                <Field label="Areas served (comma separated)">
                  <input className="cc-input" value={contractorForm.areasServed} onChange={(e) => setContractorField('areasServed', e.target.value)} />
                </Field>
                <Field label="Specialities (comma separated)">
                  <input className="cc-input" value={contractorForm.specialities} onChange={(e) => setContractorField('specialities', e.target.value)} />
                </Field>
                <Field label="Years working">
                  <input className="cc-input" type="number" min="0" value={contractorForm.yearsWorking} onChange={(e) => setContractorField('yearsWorking', e.target.value)} />
                </Field>
                <Field label="Team size">
                  <input className="cc-input" type="number" min="0" value={contractorForm.teamSize} onChange={(e) => setContractorField('teamSize', e.target.value)} />
                </Field>
                <Field label="Verification level">
                  <select className="cc-input" value={contractorForm.verificationLevel} onChange={(e) => setContractorField('verificationLevel', e.target.value)}>
                    <option value="0">0 — not verified</option>
                    <option value="1">1 — phone and ID checked</option>
                    <option value="2">2 — site visit and references</option>
                    <option value="3">3 — completed jobs verified</option>
                  </select>
                </Field>
                <Field label="Status">
                  <select className="cc-input" value={contractorForm.status} onChange={(e) => setContractorField('status', e.target.value)}>
                    <option value="inactive">Inactive</option>
                    <option value="active">Active</option>
                  </select>
                </Field>
              </div>
              <div className="border-t border-line pt-6">
                <h3 className="text-sm font-semibold">Private details</h3>
                <p className="mt-1 text-xs text-ink/70">Stored for admin use only. Never shown publicly.</p>
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <Field label="Phone" hint={contractorPhoneError ? undefined : '10 digits, optionally prefixed with 0, 91 or +91.'}>
                    <input
                      aria-invalid={Boolean(contractorPhoneError)}
                      autoComplete="tel"
                      className="cc-input"
                      inputMode="numeric"
                      onChange={(e) => setContractorField('phone', e.target.value)}
                      type="tel"
                      value={contractorForm.phone}
                    />
                    <FieldError message={contractorPhoneError} />
                  </Field>
                  <Field label="UPI ID">
                    <input
                      aria-invalid={Boolean(contractorUpiError)}
                      className="cc-input"
                      onChange={(e) => setContractorField('upiId', e.target.value)}
                      placeholder="name@bank"
                      value={contractorForm.upiId}
                    />
                    <FieldError message={contractorUpiError} />
                  </Field>
                  <Field label="Udyam number">
                    <input
                      aria-invalid={Boolean(contractorUdyamError)}
                      className="cc-input"
                      onChange={(e) => setContractorField('udyamNumber', e.target.value)}
                      placeholder="UDYAM-KR-03-0012345"
                      value={contractorForm.udyamNumber}
                    />
                    <FieldError message={contractorUdyamError} />
                  </Field>
                  <Field label="References (comma separated)"><input className="cc-input" value={contractorForm.references} onChange={(e) => setContractorField('references', e.target.value)} /></Field>
                  <Field label="ID proof reference"><input className="cc-input" value={contractorForm.idProofUrl} readOnly /></Field>
                  <Field label="Admin notes"><textarea className="cc-input" rows="3" value={contractorForm.adminNotes} onChange={(e) => setContractorField('adminNotes', e.target.value)} /></Field>
                </div>
                {contractorForm.phone ? (
                  <div className="mt-5 rounded-sm border border-line bg-white p-4">
                    <p className="text-sm font-semibold">Message this contractor</p>
                    <p className="mt-1 text-xs text-ink/70">Edit the prefilled text before opening WhatsApp. Nothing is recorded on the platform.</p>
                    <div className="mt-3">
                      <WhatsAppButton
                        editable
                        label="Message contractor on WhatsApp"
                        message={`Hello ${contractorForm.businessName || 'there'}, this is Continuous Craft.`}
                        phone={contractorForm.phone}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-3">
                <button className="cc-btn-primary" type="submit">Submit for approval</button>
                <button
                  className="cc-btn-ghost"
                  type="button"
                  onClick={async () => {
                    const payload = { businessName: contractorForm.businessName, saveAsDraft: true };
                    try {
                      const path = editingContractorId ? `/admin/contractors/${editingContractorId}` : '/admin/contractors';
                      const result = await apiJson(path, editingContractorId ? 'PUT' : 'POST', payload);
                      await loadContractors();
                      selectContractor(result.contractor);
                      setNotice('Saved as draft.');
                    } catch (err) { setError(err.message); }
                  }}
                >
                  Save as draft
                </button>
              </div>
            </form>
          ) : null}

          {tab === 'packages' ? (
            <div className="space-y-8">
              <div>
                <h2 className="font-display text-2xl">Packages</h2>
                <p className="mt-1 text-xs text-ink/70">
                  {contractorForm.id ? 'New packages are pending until an admin approves them.' : 'Select a contractor first.'}
                </p>
              </div>
              <form className="grid gap-5 sm:grid-cols-2" onSubmit={savePackage}>
                <Field label="Name"><input className="cc-input" value={packageForm.name} onChange={(e) => setPackageField('name', e.target.value)} required /></Field>
                <Field label="Category"><input className="cc-input" value={packageForm.category} onChange={(e) => setPackageField('category', e.target.value)} required /></Field>
                <Field label="Level">
                  <select className="cc-input" value={packageForm.level} onChange={(e) => setPackageField('level', e.target.value)}>
                    <option value="basic">Basic</option>
                    <option value="standard">Standard</option>
                    <option value="premium">Premium</option>
                  </select>
                </Field>
                <Field label="Amount"><input className="cc-input" type="number" min="0" value={packageForm.amount} onChange={(e) => setPackageField('amount', e.target.value)} /></Field>
                <Field label="Materials (comma separated)"><input className="cc-input" value={packageForm.materials} onChange={(e) => setPackageField('materials', e.target.value)} /></Field>
                <Field label="Exclusions (comma separated)"><input className="cc-input" value={packageForm.exclusions} onChange={(e) => setPackageField('exclusions', e.target.value)} /></Field>
                <Field label="Warranty"><input className="cc-input" value={packageForm.warranty} onChange={(e) => setPackageField('warranty', e.target.value)} /></Field>
                <Field label="Price basis"><input className="cc-input" value={packageForm.priceBasis} onChange={(e) => setPackageField('priceBasis', e.target.value)} /></Field>
                <div className="flex items-end sm:col-span-2">
                  <button className="cc-btn-primary" disabled={!contractorForm.id} type="submit">Submit package</button>
                </div>
              </form>
              <div>
                <h3 className="text-sm font-semibold">Saved packages</h3>
                <div className="mt-3"><PackageList packages={packages} onEdit={editPackage} /></div>
              </div>
            </div>
          ) : null}

          {tab === 'photos' ? (
            <div className="space-y-8">
              <div>
                <h2 className="font-display text-2xl">Photos</h2>
                <p className="mt-1 text-xs text-ink/70">Portfolio and material photos are public only after approval. ID proof stays private.</p>
              </div>
              <PhotoForm onSubmit={uploadPhoto} disabled={!contractorForm.id} photoForm={photoForm} setPhotoForm={setPhotoForm} />
              <div>
                <h3 className="text-sm font-semibold">Uploaded photos</h3>
                <div className="mt-3"><PhotoList photos={photos} /></div>
              </div>
            </div>
          ) : null}

          {tab === 'approvals' ? (
            <div className="space-y-8">
              <div>
                <h2 className="font-display text-2xl">Approval queue</h2>
                <p className="mt-1 text-xs text-ink/70">Pending submissions from admins and contractors.</p>
              </div>
              {queue.length === 0 ? (
                <EmptyState>Nothing pending</EmptyState>
              ) : (
                <ul className="space-y-3">
                  {queue.map((item) => (
                    <li className="rounded-sm border border-line bg-white p-4" key={`${item.type}-${item.id}`}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">{item.data.businessName || item.data.name || item.data.caption || item.type}</p>
                          <p className="mt-1 text-xs text-ink/70">
                            {item.type} · submitted {item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '—'}
                            {item.hasLiveVersion ? ' · live version available' : ''}
                          </p>
                        </div>
                        <Badge status={item.status} />
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <input
                          className="cc-input max-w-sm flex-1"
                          placeholder="Reason (required to reject)"
                          value={decisionReason}
                          onChange={(e) => setDecisionReason(e.target.value)}
                        />
                        <button className="cc-btn-primary" onClick={() => decide(item, 'approve')} type="button">Approve</button>
                        <button className="cc-btn-ghost" onClick={() => decide(item, 'reject')} type="button">Reject</button>
                        <button className="cc-btn-ghost" onClick={() => decide(item, 'pause')} type="button">Pause</button>
                        <button className="cc-btn-ghost" onClick={() => decide(item, 'resume')} type="button">Resume</button>
                        <button className="text-xs font-semibold text-forest" onClick={() => showHistory(item)} type="button">History</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {history ? (
                <div className="rounded-sm border border-line bg-white p-4">
                  <h3 className="text-sm font-semibold">Status history — {history.item.type}</h3>
                  <ol className="mt-3 space-y-2 text-xs text-ink/70">
                    {history.entries.map((entry) => (
                      <li key={entry.id} className="flex flex-wrap gap-2 border-b border-line pb-2 last:border-0">
                        <span>{new Date(entry.changedAt).toLocaleString()}</span>
                        <span>{entry.fromStatus || '—'} → <strong>{entry.toStatus}</strong></span>
                        <span className="text-ink/70">{entry.actorEmail}</span>
                        {entry.reason ? <span className="text-ink/70">{entry.reason}</span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>) : null}
    </main>
  );
}

function ContractorTermsCard() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api('/contractor/platform-terms').then((data) => { if (alive) setStatus(data); }).catch((err) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, []);

  return (
    <section className="cc-card p-6">
      <h2 className="font-display text-xl">Platform terms</h2>
      {error ? <p className="mt-3 text-sm text-red-800" role="alert">{error}</p> : null}
      {!status && !error ? <p className="mt-3 text-sm text-ink/70">Loading...</p> : null}
      {status ? (
        <div className="mt-3 space-y-3 text-sm">
          <p><span className="font-semibold">Current version:</span> {status.version}</p>
          <p><span className="font-semibold">Accepted version:</span> {status.acceptedVersion || '—'}</p>
          <p><span className="font-semibold">Accepted at:</span> {status.acceptedAt ? new Date(status.acceptedAt).toLocaleString() : '—'}</p>
          <p className="text-xs text-ink/70">You accept the platform terms once. If the terms change, you will be asked to accept the new version once.</p>
          <details className="rounded-sm border border-line bg-white p-4 text-xs">
            <summary className="cursor-pointer font-semibold">View platform terms</summary>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              {(status.terms || []).map((term) => <li key={term}>{term}</li>)}
            </ul>
          </details>
          <a className="cc-btn-ghost inline-flex text-xs" href="/api/contractor/platform-terms/pdf">Download platform terms copy</a>
        </div>
      ) : null}
    </section>
  );
}

function ContractorApp({ session, logout, onSessionChanged }) {
  const [termsAccepted, setTermsAccepted] = useState(false);
  const initialPath = typeof window === 'undefined' ? '' : window.location.pathname;
  const [tab, setTab] = useState(() => contractorTabFromPath(initialPath));
  const [selectedThreadId, setSelectedThreadId] = useState(() => messageIdFromPath(initialPath));
  const [contractor, setContractor] = useState(null);
  const [packages, setPackages] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [form, setForm] = useState(emptyContractor);
  const [packageForm, setPackageForm] = useState(emptyPackage);
  const [photoForm, setPhotoForm] = useState({ kind: 'portfolio', caption: '', file: null });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const profilePhoneError = form.phone
    ? validateIndianMobile(form.phone, { required: false })
    : '';
  const profileUpiError = form.upiId ? validateUpiId(form.upiId, { required: false }) : '';
  const profileUdyamError = form.udyamNumber
    ? validateUdyamNumber(form.udyamNumber, { required: false })
    : '';

  const load = useCallback(async () => {
    try {
      const [me, pkgs, ph] = await Promise.all([
        api('/contractor/me'),
        api('/contractor/packages'),
        api('/contractor/photos'),
      ]);
      setContractor(me.contractor);
      setPackages(pkgs.packages);
      setPhotos(ph.photos);
      setForm({
        ...emptyContractor,
        ...me.contractor,
        areasServed: (me.contractor.areasServed || []).join(', '),
        specialities: (me.contractor.specialities || []).join(', '),
        references: (me.contractor.references || []).join(', '),
      });
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { api('/contractor/platform-terms').then((s)=>setTermsAccepted(Boolean(s.accepted))).catch(()=>{}); }, []);
  useEffect(() => { if (termsAccepted) load(); }, [load, termsAccepted]);

  function navigate(destination) {
    const path = String(destination || '');
    if (typeof window !== 'undefined' && path.startsWith('/contractor/')) {
      window.history.pushState({}, '', path);
    }
    setTab(contractorTabFromPath(path));
    const threadId = messageIdFromPath(path);
    if (threadId) setSelectedThreadId(threadId);
  }

  function selectThread(threadId) {
    setSelectedThreadId(threadId);
    if (typeof window !== 'undefined' && threadId) {
      window.history.pushState({}, '', `/contractor/messages/${threadId}`);
    }
  }

  async function saveProfile(event, saveAsDraft = false) {
    event.preventDefault();
    const message = profilePhoneError || profileUpiError || profileUdyamError;
    if (message) {
      setError(message);
      return;
    }
    setError('');
    setNotice('');
    try {
      const payload = {
        businessName: form.businessName,
        areasServed: form.areasServed.split(',').map((v) => v.trim()).filter(Boolean),
        specialities: form.specialities.split(',').map((v) => v.trim()).filter(Boolean),
        yearsWorking: Number(form.yearsWorking),
        teamSize: Number(form.teamSize),
        phone: form.phone,
        upiId: form.upiId,
        udyamNumber: form.udyamNumber,
        references: form.references.split(',').map((v) => v.trim()).filter(Boolean),
        saveAsDraft,
      };
      await apiJson('/contractor/profile', 'PUT', payload);
      await load();
      setNotice(saveAsDraft ? 'Saved as draft.' : 'Profile submitted for approval.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function savePackage(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiJson('/contractor/packages', 'POST', {
        name: packageForm.name,
        category: packageForm.category,
        level: packageForm.level,
        materials: packageForm.materials.split(',').map((v) => v.trim()).filter(Boolean),
        exclusions: packageForm.exclusions.split(',').map((v) => v.trim()).filter(Boolean),
        warranty: packageForm.warranty,
        priceBasis: packageForm.priceBasis,
        amount: Number(packageForm.amount),
      });
      setPackageForm(emptyPackage);
      await load();
      setNotice('Package submitted for approval.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function uploadPhoto(event) {
    event.preventDefault();
    if (!photoForm.file) return setError('Choose a photo first.');
    setError('');
    setNotice('');
    const formData = new FormData();
    formData.append('kind', photoForm.kind);
    formData.append('caption', photoForm.caption);
    formData.append('photo', photoForm.file);
    try {
      await api('/contractor/photos', { method: 'POST', body: formData });
      setPhotoForm({ kind: 'portfolio', caption: '', file: null });
      event.target.reset();
      await load();
      setNotice('Photo submitted for approval.');
    } catch (err) {
      setError(err.message);
    }
  }

  if (!termsAccepted) return <ContractorPlatformTermsGate onAccepted={() => setTermsAccepted(true)} />;
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <Header session={session} logout={logout} label="Contractor" />
      <Tabs
        tab={tab}
        setTab={setTab}
        tabs={[
          { key: 'profile', label: 'Profile' },
          { key: 'packages', label: 'Packages' },
          { key: 'photos', label: 'Photos' },
          { key: 'workflow', label: 'Quotes & agreements' },
          { key: 'projects', label: 'Projects' },
          { key: 'payments', label: 'Payments' },
          { key: 'messages', label: 'Messages' },
          { key: 'notifications', label: 'Notifications' },
          { key: 'account', label: 'Account' },
        ]}
      />
      <Notice error={error} notice={notice} />

      {tab === 'account' ? (
        <div className="mt-8 grid max-w-4xl gap-6 lg:grid-cols-2">
          <ChangePasswordPanel onChanged={onSessionChanged} logout={logout} />
          <ContractorTermsCard />
        </div>
      ) : null}
      {tab === 'workflow' ? <ContractorWork /> : null}
      {tab === 'projects' ? <ContractorProjects /> : null}
      {tab === 'payments' ? <ContractorPayments /> : null}
      {tab === 'messages' ? (
        <MessagesPanel
          role="contractor"
          initialThreadId={selectedThreadId}
          onSelectThread={selectThread}
        />
      ) : null}
      {tab === 'notifications' ? <NotificationsPanel role="contractor" onNavigate={navigate} /> : null}

      {!['workflow', 'projects', 'payments', 'messages', 'notifications', 'account'].includes(tab) ? (<section className="cc-card mt-8 p-6">
        {contractor ? (
          <div className="mb-6 flex flex-wrap items-center gap-3 border-b border-line pb-4">
            <span className="font-display text-xl">{contractor.businessName}</span>
            <Badge status={contractor.approvalStatus} />
            {contractor.rejectionReason ? <span className="text-xs text-red-700">{contractor.rejectionReason}</span> : null}
          </div>
        ) : null}

        {tab === 'profile' ? (
          <form className="space-y-6" onSubmit={(e) => saveProfile(e, false)}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Business name"><input className="cc-input" value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} required /></Field>
              <Field label="Areas served (comma separated)"><input className="cc-input" value={form.areasServed} onChange={(e) => setForm({ ...form, areasServed: e.target.value })} /></Field>
              <Field label="Specialities (comma separated)"><input className="cc-input" value={form.specialities} onChange={(e) => setForm({ ...form, specialities: e.target.value })} /></Field>
              <Field label="Years working"><input className="cc-input" type="number" min="0" value={form.yearsWorking} onChange={(e) => setForm({ ...form, yearsWorking: e.target.value })} /></Field>
              <Field label="Team size"><input className="cc-input" type="number" min="0" value={form.teamSize} onChange={(e) => setForm({ ...form, teamSize: e.target.value })} /></Field>
              <Field label="References (comma separated)"><input className="cc-input" value={form.references} onChange={(e) => setForm({ ...form, references: e.target.value })} /></Field>
              <Field label="Phone" hint={profilePhoneError ? undefined : '10 digits, optionally prefixed with 0, 91 or +91.'}>
                <input
                  aria-invalid={Boolean(profilePhoneError)}
                  autoComplete="tel"
                  className="cc-input"
                  inputMode="numeric"
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  type="tel"
                  value={form.phone}
                />
                <FieldError message={profilePhoneError} />
              </Field>
              <Field label="UPI ID">
                <input
                  aria-invalid={Boolean(profileUpiError)}
                  className="cc-input"
                  onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                  placeholder="name@bank"
                  value={form.upiId}
                />
                <FieldError message={profileUpiError} />
              </Field>
              <Field label="Udyam number">
                <input
                  aria-invalid={Boolean(profileUdyamError)}
                  className="cc-input"
                  onChange={(e) => setForm({ ...form, udyamNumber: e.target.value })}
                  placeholder="UDYAM-KR-03-0012345"
                  value={form.udyamNumber}
                />
                <FieldError message={profileUdyamError} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-3">
              <button className="cc-btn-primary" type="submit">Submit profile</button>
              <button className="cc-btn-ghost" type="button" onClick={(e) => saveProfile(e, true)}>Save as draft</button>
            </div>
          </form>
        ) : null}

        {tab === 'packages' ? (
          <div className="space-y-8">
            <form className="grid gap-5 sm:grid-cols-2" onSubmit={savePackage}>
              <Field label="Name"><input className="cc-input" value={packageForm.name} onChange={(e) => setPackageForm({ ...packageForm, name: e.target.value })} required /></Field>
              <Field label="Category"><input className="cc-input" value={packageForm.category} onChange={(e) => setPackageForm({ ...packageForm, category: e.target.value })} required /></Field>
              <Field label="Level">
                <select className="cc-input" value={packageForm.level} onChange={(e) => setPackageForm({ ...packageForm, level: e.target.value })}>
                  <option value="basic">Basic</option><option value="standard">Standard</option><option value="premium">Premium</option>
                </select>
              </Field>
              <Field label="Amount"><input className="cc-input" type="number" min="0" value={packageForm.amount} onChange={(e) => setPackageForm({ ...packageForm, amount: e.target.value })} /></Field>
              <Field label="Materials (comma separated)"><input className="cc-input" value={packageForm.materials} onChange={(e) => setPackageForm({ ...packageForm, materials: e.target.value })} /></Field>
              <Field label="Exclusions (comma separated)"><input className="cc-input" value={packageForm.exclusions} onChange={(e) => setPackageForm({ ...packageForm, exclusions: e.target.value })} /></Field>
              <div className="flex items-end sm:col-span-2"><button className="cc-btn-primary" type="submit">Submit package</button></div>
            </form>
            <PackageList packages={packages} />
          </div>
        ) : null}

        {tab === 'photos' ? (
          <div className="space-y-8">
            <PhotoForm onSubmit={uploadPhoto} photoForm={photoForm} setPhotoForm={setPhotoForm} />
            <PhotoList photos={photos} />
          </div>
        ) : null}
      </section>) : null}
    </main>
  );
}

export default function ConsoleApp() {
  const [session, setSession] = useState(undefined);

  const checkSession = useCallback(async () => {
    try {
      setSession(await api('/auth/me'));
    } catch {
      setSession(null);
    }
  }, []);

  useEffect(() => { checkSession(); }, [checkSession]);

  useEffect(() => {
    window.addEventListener(PASSWORD_CHANGE_EVENT, checkSession);
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, checkSession);
  }, [checkSession]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setSession(null);
  }

  if (session === undefined) return <main className="p-10 text-sm text-ink/70">Loading…</main>;
  if (!session) return <Login onLogin={checkSession} />;
  if (session.mustChangePassword) {
    return <ChangePasswordScreen session={session} onChanged={checkSession} logout={logout} />;
  }
  if (session.role === 'contractor') {
    return <ContractorApp session={session} logout={logout} onSessionChanged={checkSession} />;
  }
  return <AdminApp session={session} logout={logout} onSessionChanged={checkSession} />;
}
