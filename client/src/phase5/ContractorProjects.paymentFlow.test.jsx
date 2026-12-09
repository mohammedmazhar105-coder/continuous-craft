import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContractorProjects } from '../phase5/Phase5Panels.jsx';

const apiMock = vi.fn();
const apiJsonMock = vi.fn();
vi.mock('../api.js', () => ({ api: (...a) => apiMock(...a), apiJson: (...a) => apiJsonMock(...a) }));

describe('ContractorProjects payment-flow display', () => {
  beforeEach(() => {
    apiMock.mockReset(); apiJsonMock.mockReset();
    apiMock.mockImplementation(async (path) => {
      if (path === '/contractor/projects') return { projects: [{ id: 'p1', title: 'Kitchen', status: 'active', contractorId: 'c1', createdAt: '2026-12-01T00:00:00Z', feeSnapshot: { contractorFeeRate: 0.1 }, milestones: [{ id: 'm1', sequence: 1, title: 'Stage 1', amount: 1000, status: 'awaiting_payment', proofs: [] }, { id: 'm2', sequence: 2, title: 'Stage 2', amount: 2000, status: 'approved', proofs: [] }] }] };
      if (path === '/contractor/issues') return { issues: [] };
      if (path === '/contractor/projects/p1/ledger') return { entries: [
        { id: 'l2f', milestoneId: 'm2', type: 'contractor_fee', amount: 200, createdAt: '2026-12-02T00:00:00Z' },
        { id: 'l2r', milestoneId: 'm2', type: 'contractor_release', amount: 1800, createdAt: '2026-12-02T00:00:00Z' },
        { id: 'l1f', milestoneId: 'm1', type: 'homeowner_funding', amount: 1000, createdAt: '2026-12-01T00:00:00Z' },
      ] };
      return {};
    });
  });

  it('shows waiting-for-funding, release status, and net amount after fee', async () => {
    render(<ContractorProjects />);
    expect(await screen.findByText('Project p1')).toBeInTheDocument();
    expect(screen.getAllByText(/Paid to Continuous Craft/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Waiting for payment to Continuous Craft' })).toBeDisabled();
    expect(screen.getAllByText(/Released to contractor/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Net amount after fee/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1,800/).length).toBeGreaterThan(0);
  });
});