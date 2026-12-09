import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiJson } from '../../api.js';
import AdminOverview from './AdminOverview.jsx';
import AdminUsers from './AdminUsers.jsx';
import AdminFinance from './AdminFinance.jsx';
import AdminIssues from './AdminIssues.jsx';

vi.mock('../../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  apiJson.mockResolvedValue({});
});

describe('AdminOverview', () => {
  it('renders DB-derived counts and navigates via metric cards', async () => {
    api.mockImplementation(async () => ({
      users: 12, homeowners: 8, contractors: 4, pendingContractorVerification: 2,
      activeProjects: 3, projectsNeedingAttention: 1, openIssues: 5, pendingMilestoneApprovals: 2,
      paymentRecords: 7, outstandingProposedFees: 4,
    }));
    const onNavigate = vi.fn();
    render(<AdminOverview onNavigate={onNavigate} />);

    expect(await screen.findByText('Operations overview')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Open issues/ }));
    expect(onNavigate).toHaveBeenCalledWith('issues');
  });

  it('shows loading and error states', async () => {
    api.mockImplementation(async () => { throw new Error('Dashboard unavailable'); });
    render(<AdminOverview />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Dashboard unavailable');
  });
});

describe('AdminUsers', () => {
  beforeEach(() => {
    api.mockImplementation(async (path) => {
      if (path.startsWith('/admin/users?')) return { users: [{ id: 'u1', name: 'Asha', email: 'asha@example.com', role: 'homeowner', status: 'active', passwordHash: 'SENSITIVE-HASH' }] };
      if (path === '/admin/users') return { users: [{ id: 'u1', name: 'Asha', email: 'asha@example.com', role: 'homeowner', status: 'active', passwordHash: 'SENSITIVE-HASH' }] };
      if (path === '/admin/users/u1') return { user: { id: 'u1', name: 'Asha', email: 'asha@example.com', role: 'homeowner', status: 'active', passwordHash: 'SENSITIVE-HASH', permissions: ['projects:read'] }, activity: [{ id: 'a1', description: 'Logged in', createdAt: '2026-11-20' }] };
      return {};
    });
  });

  it('filters users and never displays password hashes', async () => {
    render(<AdminUsers />);
    expect(await screen.findByText('Asha')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('User role filter'), { target: { value: 'contractor' } });
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/admin/users?role=contractor');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('Logged in')).toBeInTheDocument();
    expect(screen.queryByText(/SENSITIVE-HASH/)).not.toBeInTheDocument();
    expect(screen.getByText(/projects:read/)).toBeInTheDocument();
  });

  it('updates account status with a reason', async () => {
    render(<AdminUsers />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
    fireEvent.change(await screen.findByLabelText('New account status'), { target: { value: 'suspended' } });
    fireEvent.change(screen.getByLabelText('Status change reason'), { target: { value: 'Verification review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update status' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/admin/users/u1/status', 'POST', { status: 'suspended', reason: 'Verification review' });
    });
  });
});

describe('AdminFinance', () => {
  it('shows company-collected queues and legacy payment records', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/admin/payments/queues') return {
        awaitingFunding: [{ milestoneId: 'm1', title: 'Stage 1', sequence: 1, amount: 1000, status: 'awaiting_payment', projectId: 'p1', homeownerName: 'Asha', contractorName: 'Build Co', updatedAt: '2026-12-09T00:00:00Z' }],
        needsStaffReview: [], disputed: [], releases: [], settlements: [],
      };
      if (path.startsWith('/admin/payments')) return { payments: [{ id: 'p1', amount: 5000, upiRef: 'UPI-9', status: 'recorded', confirmation: null }] };
      if (path.startsWith('/admin/fees')) return { fees: [{ id: 'f1', payerRole: 'contractor', amount: 500, status: 'proposed' }] };
      return {};
    });
    render(<AdminFinance />);
    expect(await screen.findByText('UPI-9')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Confirm paid to Continuous Craft' })).toBeInTheDocument();
    expect(screen.getByText(/Not confirmed by contractor/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('UPI reference search'), { target: { value: 'UPI-9' } });
    await waitFor(() => expect(api).toHaveBeenCalledWith('/admin/payments?upiRef=UPI-9'));

    fireEvent.change(screen.getByLabelText('Fee payer role filter'), { target: { value: 'contractor' } });
    await waitFor(() => expect(api).toHaveBeenCalledWith('/admin/fees?payerRole=contractor'));
    expect(screen.getByText(/Legacy payment rows are append-only records/)).toBeInTheDocument();
  });

  it('handles funding, review/dispute decisions, release/refund, cancellation preview and settlement while keeping legacy records readable', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/admin/payments/queues') return {
        awaitingFunding: [{ milestoneId: 'm-fund', title: 'Foundation', sequence: 1, amount: 1000, status: 'awaiting_payment', projectId: 'p1', homeownerName: 'Asha', contractorName: 'Build Co', updatedAt: '2026-12-09T00:00:00Z' }],
        needsStaffReview: [{ milestoneId: 'm-review', title: 'Framing', sequence: 2, amount: 2000, status: 'needs_staff_review', projectId: 'p1', homeownerName: 'Asha', contractorName: 'Build Co', updatedAt: '2026-12-09T00:00:00Z', approvalDueAt: '2026-12-12T00:00:00Z' }],
        disputed: [{ milestoneId: 'm-dispute', title: 'Paint', sequence: 3, amount: 500, status: 'disputed', projectId: 'p1', homeownerName: 'Asha', contractorName: 'Build Co', updatedAt: '2026-12-09T00:00:00Z' }],
        releases: [{ milestoneId: 'm-release', title: 'Handover', sequence: 4, amount: 1000, status: 'approved', projectId: 'p1', homeownerName: 'Asha', contractorName: 'Build Co', contractorFeeRate: 0.1, updatedAt: '2026-12-09T00:00:00Z' }],
        settlements: [{ milestoneId: 'm-settle', title: 'Cancelled stage', sequence: 5, amount: 800, status: 'funded', projectId: 'p2', homeownerName: 'Asha', contractorName: 'Build Co', updatedAt: '2026-12-09T00:00:00Z' }],
      };
      if (path.startsWith('/admin/payments')) return { payments: [{ id: 'pay-legacy', amount: 5000, upiRef: 'UPI-LEGACY', status: 'recorded', confirmation: null, projectId: 'p-old', createdAt: '2026-01-01T00:00:00Z' }] };
      if (path.startsWith('/admin/fees')) return { fees: [{ id: 'fee-legacy', payerRole: 'contractor', amount: 500, status: 'proposed', projectId: 'p-old', createdAt: '2026-01-01T00:00:00Z' }] };
      return {};
    });
    apiJson.mockImplementation(async (path) => {
      if (path.includes('/cancellation/preview')) {
        return {
          rows: [{ milestoneId: 'm-settle', title: 'Cancelled stage', funded: 800, completed: 200, fee: 20, contractorPayout: 180, homeownerRefund: 600 }],
          totals: { funded: 800, completed: 200, fee: 20, contractorPayout: 180, homeownerRefund: 600 },
        };
      }
      return { ok: true };
    });

    render(<AdminFinance />);

    expect(await screen.findByText('UPI-LEGACY')).toBeInTheDocument();
    expect(screen.getByText(/Not confirmed by contractor/)).toBeInTheDocument();
    expect(screen.getByText(/Legacy payment rows are append-only records/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Fund amount m-fund'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Fund reference m-fund'), { target: { value: 'BANK-1' } });
    fireEvent.change(screen.getByLabelText('Fund note m-fund'), { target: { value: 'received' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm paid to Continuous Craft' }));
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/milestones/m-fund/fund', 'POST', { amount: 1000, reference: 'BANK-1', note: 'received' }));

    fireEvent.change(screen.getByLabelText('Decision m-review'), { target: { value: 'partial' } });
    fireEvent.change(screen.getByLabelText('Completed work m-review'), { target: { value: '1200' } });
    fireEvent.change(screen.getByLabelText('Decision reference m-review'), { target: { value: 'REV-1' } });
    fireEvent.change(screen.getByLabelText('Decision reason m-review'), { target: { value: 'Only part completed per scope.' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Record decision' })[0]);
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/milestones/m-review/decision', 'POST', { decision: 'partial', reason: 'Only part completed per scope.', reference: 'REV-1', note: '', completedWorkValue: 1200 }));

    fireEvent.change(screen.getByLabelText('Dispute decision m-dispute'), { target: { value: 'redo' } });
    fireEvent.change(screen.getByLabelText('Dispute reference m-dispute'), { target: { value: 'DIS-1' } });
    fireEvent.change(screen.getByLabelText('Dispute reason m-dispute'), { target: { value: 'Photos do not match scope.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record dispute decision' }));
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/milestones/m-dispute/decision', 'POST', { decision: 'redo', reason: 'Photos do not match scope.', reference: 'DIS-1', note: '' }));

    fireEvent.change(screen.getByLabelText('Release amount m-release'), { target: { value: '900' } });
    fireEvent.change(screen.getByLabelText('Release reference m-release'), { target: { value: 'REL-1' } });
    fireEvent.change(screen.getByLabelText('Release note m-release'), { target: { value: 'net payout' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record release' }));
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/milestones/m-release/release', 'POST', { amount: 900, reference: 'REL-1', note: 'net payout' }));

    fireEvent.change(screen.getByLabelText('Refund amount m-release'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Refund reference m-release'), { target: { value: 'REF-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record full refund' }));
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/milestones/m-release/refund', 'POST', { amount: 1000, reference: 'REF-1', note: '' }));

    fireEvent.change(screen.getByLabelText('Completed work value m-settle'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Settlement reference m-settle'), { target: { value: 'CAN-1' } });
    fireEvent.change(screen.getByLabelText('Settlement reason m-settle'), { target: { value: 'Project cancelled after partial work.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview split' }));
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/projects/p2/cancellation/preview', 'POST', { milestones: [{ milestoneId: 'm-settle', completedWorkValue: 200 }] }));

    expect(await screen.findByText('Preview before saving')).toBeInTheDocument();
    expect(screen.getByText((content) => content.toLowerCase().includes('refunded to homeowner') && content.includes('600'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and record settlement' }));
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/admin/projects/p2/cancellation/settle', 'POST', {
      reason: 'Project cancelled after partial work.',
      reference: 'CAN-1',
      note: '',
      milestones: [{ milestoneId: 'm-settle', completedWorkValue: 200 }],
    }));
  });
});

describe('AdminIssues', () => {
  beforeEach(() => {
    api.mockImplementation(async (path) => {
      if (path.startsWith('/admin/issues')) return { issues: [{ id: 'i1', title: 'Scratch', status: 'open', projectId: 'p1', milestoneId: 'm1', raisedBy: 'Asha', description: 'Mark on cabinet' }] };
      if (path === '/admin/projects/p1/detail') return { project: { id: 'p1' }, frozenMilestoneState: 'submitted' };
      return {};
    });
  });

  it('assigns an admin and records a part-payment decision', async () => {
    render(<AdminIssues />);
    fireEvent.click(await screen.findByRole('button', { name: /Scratch/ }));
    expect(await screen.findByText('submitted')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Admin id'), { target: { value: 'admin-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/admin/issues/i1/assign', 'POST', { adminId: 'admin-1' });
    });

    fireEvent.change(screen.getByLabelText('Issue decision'), { target: { value: 'part_payment' } });
    fireEvent.change(await screen.findByLabelText('Part payment amount'), { target: { value: '1500' } });
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Agreed partial correction' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/admin/issues/i1/decision', 'POST', {
        decision: 'part_payment', reason: 'Agreed partial correction', amount: 1500,
      });
    });
  });
});