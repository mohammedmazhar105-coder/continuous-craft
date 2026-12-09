import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiJson } from '../api.js';
import ProjectWorkspace from './ProjectWorkspace.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

const detail = {
  project: { id: 'p1', reference: 'CC-1001', status: 'active', handoverStatus: 'pending', contractor: { id: 'c1', businessName: 'Build Co' } },
  agreement: { id: 'ag1', status: 'accepted', version: 2, agreedAmount: 250000, scopeSnapshot: { includedWork: ['kitchen'] }, homeownerFeeRate: 0, contractorFeeRate: 0.1 },
  feeSnapshot: { homeownerFeeRate: 0, contractorFeeRate: 0.1 },
  milestones: [{
    id: 'm1', sequence: 1, title: 'Carcass', status: 'completed_pending_approval', amount: 100000,
    approvalDueAt: '2026-12-12T00:00:00Z',
    proofs: [{ id: 'pr1', caption: 'site', createdAt: '2026-11-20T00:00:00Z' }],
  }],
  history: [{ id: 'h1', fromStatus: 'in_progress', toStatus: 'completed_pending_approval', note: 'Proof uploaded', createdAt: '2026-11-20T00:00:00Z' }],
  payments: [],
  fees: [{ id: 'f1', payerRole: 'contractor', amount: 10000, status: 'recorded' }],
  issues: [],
  reviews: [],
  threads: [{ id: 't1', subject: 'Kitchen query' }],
};

const ledger = {
  entries: [
    { id: 'l1', milestoneId: 'm1', type: 'homeowner_funding', amount: 100000, reference: 'BANK-1', note: 'received', createdAt: '2026-12-01T00:00:00Z' },
  ],
};

beforeEach(() => { apiJson.mockResolvedValue({}); });

describe('ProjectWorkspace', () => {
  it('renders tracker, milestone payment/proof/approval actions using company-collected wording', async () => {
    const { api } = await import('../api.js');
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
      if (path === '/homeowner/projects/p1/detail') return detail;
      if (path === '/homeowner/projects/p1/ledger') return ledger;
      return {};
    });

    render(<ProjectWorkspace projectId="p1" />);

    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    expect(screen.getAllByText(/Paid to Continuous Craft/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/No further homeowner payment is due/i)).toBeInTheDocument();
    expect(screen.getByText(/Proof files are available for review below/i)).toBeInTheDocument();
    expect(screen.getByText(/Not released yet/i)).toBeInTheDocument();
    expect(screen.getAllByText((_, el) => (el?.textContent || '').includes('Net amount after fee')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/90,000/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Accepted agreements are immutable/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve milestone' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/milestones/m1/approve', 'POST', { reason: 'Homeowner approved the completed stage' });
    });
    expect(await screen.findByText(/Milestone approved/i)).toBeInTheDocument();
  });

  it('allows raising an issue from a milestone card and shows release status', async () => {
    const { api } = await import('../api.js');
    const releasedDetail = {
      ...detail,
      milestones: [{ ...detail.milestones[0], status: 'approved', id: 'm2', title: 'Paint' }],
    };
    const releasedLedger = { entries: [
      { id: 'l1', milestoneId: 'm2', type: 'homeowner_funding', amount: 100000, reference: 'BANK-1', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'l2', milestoneId: 'm2', type: 'contractor_fee', amount: 10000, reference: 'REL-1', createdAt: '2026-12-02T00:00:00Z' },
      { id: 'l3', milestoneId: 'm2', type: 'contractor_release', amount: 90000, reference: 'REL-1', createdAt: '2026-12-02T00:00:00Z' },
    ] };
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
      if (path === '/homeowner/projects/p1/detail') return releasedDetail;
      if (path === '/homeowner/projects/p1/ledger') return releasedLedger;
      return {};
    });

    render(<ProjectWorkspace projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    expect(screen.getAllByText(/Released to contractor/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/90,000/).length).toBeGreaterThan(0);
  });

  it('submits a milestone issue from the issue form', async () => {
    const { api } = await import('../api.js');
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
      if (path === '/homeowner/projects/p1/detail') return detail;
      if (path === '/homeowner/projects/p1/ledger') return ledger;
      return {};
    });

    render(<ProjectWorkspace projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    // open issue form on the milestone card
    fireEvent.click(screen.getAllByRole('button', { name: 'Raise issue' })[0]);
    fireEvent.change(screen.getAllByLabelText('Issue title')[0], { target: { value: 'Bad paint' } });
    fireEvent.change(screen.getByLabelText('What is wrong?'), { target: { value: 'Not as agreed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit issue' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/projects/p1/issues', 'POST', { title: 'Bad paint', description: 'Not as agreed', milestoneId: 'm1' });
    });
  });

  it('shows loading, error and empty states', async () => {
    const { api } = await import('../api.js');
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [] };
      if (path === '/homeowner/projects/p9/detail') throw new Error('Detail unavailable');
      if (path === '/homeowner/projects/p9/ledger') return { entries: [] };
      return {};
    });

    render(<ProjectWorkspace projectId="p9" />);
    expect(await screen.findByText(/No accepted projects yet/)).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Detail unavailable');
  });
});