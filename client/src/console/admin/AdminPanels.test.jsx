import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    expect(await screen.findByRole('button', { name: 'Confirm paid to Continuous Craft' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Awaiting payment confirmation' })).toBeInTheDocument();
    expect(await screen.findByText('UPI-9')).toBeInTheDocument();
    expect(screen.getByText(/Not confirmed by contractor/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('UPI reference search'), { target: { value: 'UPI-9' } });
    await waitFor(() => expect(api).toHaveBeenCalledWith('/admin/payments?upiRef=UPI-9'));

    fireEvent.change(screen.getByLabelText('Fee payer role filter'), { target: { value: 'contractor' } });
    await waitFor(() => expect(api).toHaveBeenCalledWith('/admin/fees?payerRole=contractor'));
    expect(screen.getByText(/Legacy payment rows are append-only records/)).toBeInTheDocument();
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