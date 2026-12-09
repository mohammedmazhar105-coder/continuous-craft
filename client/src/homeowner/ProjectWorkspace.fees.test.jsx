import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiJson } from '../api.js';
import ProjectWorkspace from './ProjectWorkspace.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

const base = {
  project: { id: 'p1', reference: 'CC-1001', status: 'active', handoverStatus: 'pending', contractor: { id: 'c1', businessName: 'Build Co' } },
  agreement: { id: 'ag1', status: 'accepted', version: 2, agreedAmount: 250000, scopeSnapshot: { includedWork: ['kitchen'] }, homeownerFeeRate: 0, contractorFeeRate: 0.1 },
  feeSnapshot: { homeownerFeeRate: 0, contractorFeeRate: 0.1 },
  milestones: [{ id: 'm1', sequence: 1, title: 'Carcass', status: 'awaiting_payment', amount: 100000, proofs: [] }],
  history: [], payments: [], fees: [], issues: [], reviews: [], threads: [],
};

async function setup(detail = base, entries = []) {
  const { api } = await import('../api.js');
  api.mockImplementation(async (path) => {
    if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
    if (path === '/homeowner/projects/p1/detail') return detail;
    if (path === '/homeowner/projects/p1/ledger') return { entries };
    return {};
  });
}

beforeEach(() => { apiJson.mockResolvedValue({}); });

describe('ProjectWorkspace fee acknowledgement', () => {
  it('shows no-platform-fee message when homeowner fee is 0%', async () => {
    await setup();
    render(<ProjectWorkspace projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    expect((await screen.findAllByText(/No platform fee applies to the homeowner/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/5%/)).not.toBeInTheDocument();
  });

  it('shows real snapshot rate when a homeowner fee applies', async () => {
    const nonZero = { ...base, feeSnapshot: { homeownerFeeRate: 0.025, contractorFeeRate: 0.1 } };
    await setup(nonZero);
    render(<ProjectWorkspace projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    expect((await screen.findAllByText(/2\.5%/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/No platform fee applies to the homeowner/i)).not.toBeInTheDocument();
  });
});