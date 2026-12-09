import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiJson } from '../api.js';
import ProjectWorkspace from './ProjectWorkspace.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

const detail = {
  project: {
    id: 'p1', reference: 'CC-1001', status: 'active', handoverStatus: 'pending',
    contractor: { id: 'c1', businessName: 'Build Co', upiId: 'buildco@upi' },
  },
  agreement: { id: 'ag1', status: 'accepted', version: 2, agreedAmount: 250000, scopeSnapshot: { includedWork: ['kitchen'] }, homeownerFeeRate: 0, contractorFeeRate: 0.1 },
  feeSnapshot: { homeownerFeeRate: 0, contractorFeeRate: 0.1, paymentTerms: 'Direct UPI.', feeTerms: 'No platform fee applies to the homeowner. Proposed contractor fee: 10%.' },
  milestones: [{
    id: 'm1', sequence: 1, title: 'Carcass', status: 'approved', amount: 100000,
    proofs: [{ id: 'pr1', caption: 'site', createdAt: '2026-11-20' }],
  }],
  history: [],
  payments: [],
  fees: [],
  issues: [],
  reviews: [],
  threads: [],
};

beforeEach(() => {
  apiJson.mockResolvedValue({});
});

describe('ProjectWorkspace fee acknowledgement', () => {
  it('shows no-platform-fee message when homeowner fee is 0%', async () => {
    const { api } = await import('../api.js');
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
      if (path === '/homeowner/projects/p1/detail') return detail;
      return {};
    });

    render(<ProjectWorkspace projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record UPI payment' }));
    expect((await screen.findAllByText(/No platform fee applies to the homeowner/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/5%/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/10%/).length).toBeGreaterThan(0);
  });

  it('shows real snapshot rate when a homeowner fee applies', async () => {
    const { api } = await import('../api.js');
    const nonZero = { ...detail, feeSnapshot: { homeownerFeeRate: 0.025, contractorFeeRate: 0.1, paymentTerms: 'Direct UPI.', feeTerms: 'Proposed homeowner fee: 2.5%. Proposed contractor fee: 10%.' } };
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
      if (path === '/homeowner/projects/p1/detail') return nonZero;
      return {};
    });

    render(<ProjectWorkspace projectId="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Record UPI payment' }));
    expect((await screen.findAllByText(/2\.5%/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/No platform fee applies to the homeowner/i)).not.toBeInTheDocument();
  });
});
