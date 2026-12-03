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
  agreement: { id: 'ag1', status: 'accepted', version: 2, agreedAmount: 250000, scopeSnapshot: { includedWork: ['kitchen'] } },
  milestones: [{
    id: 'm1', sequence: 1, title: 'Carcass', status: 'submitted', amount: 100000,
    proofs: [{ id: 'pr1', caption: 'site', createdAt: '2026-11-20' }],
  }],
  history: [{ id: 'h1', description: 'Proof uploaded', createdAt: '2026-11-20' }],
  payments: [{ id: 'pay1', amount: 50000, upiRef: 'UPI123', status: 'recorded', confirmation: null }],
  fees: [{ id: 'f1', payerRole: 'homeowner', amount: 2500, status: 'recorded' }],
  issues: [{ id: 'i1', title: 'Scratch', status: 'open', description: 'Mark on cabinet' }],
  reviews: [],
  threads: [{ id: 't1', subject: 'Kitchen query' }],
};

beforeEach(() => {
  apiJson.mockResolvedValue({});
});

describe('ProjectWorkspace', () => {
  it('renders a tracker from real project data and reuses the Phase 5 approval endpoint', async () => {
    const { api } = await import('../api.js');
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [{ id: 'p1', reference: 'CC-1001', status: 'active', title: 'Kitchen' }] };
      if (path === '/homeowner/projects/p1/detail') return detail;
      return {};
    });

    render(<ProjectWorkspace projectId="p1" />);

    expect(await screen.findByRole('heading', { name: 'Project CC-1001' })).toBeInTheDocument();
    expect(screen.getByText(/Proof uploaded · recorded/)).toBeInTheDocument();
    expect(screen.getByText(/Approved · not recorded/)).toBeInTheDocument();
    expect(screen.getByText(/Issue raised · recorded/)).toBeInTheDocument();
    expect(screen.getByText(/Not confirmed by contractor/)).toBeInTheDocument();
    expect(screen.getByText(/Accepted agreements are immutable/)).toBeInTheDocument();
    expect(screen.getByText('buildco@upi')).toBeInTheDocument();
    expect(screen.getByText('You pay the contractor directly. Continuous Craft does not handle your money.')).toBeInTheDocument();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy UPI ID' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('buildco@upi'));
    expect(await screen.findByText('UPI ID copied.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve milestone' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/milestones/m1/approve', 'POST', { reason: 'Homeowner accepted the completed stage' });
    });
    expect(await screen.findByText(/Milestone approved/)).toBeInTheDocument();
  });

  it('shows loading, error and empty states', async () => {
    const { api } = await import('../api.js');
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/projects') return { projects: [] };
      if (path === '/homeowner/projects/p9/detail') throw new Error('Detail unavailable');
      return {};
    });

    render(<ProjectWorkspace projectId="p9" />);
    expect(await screen.findByText(/No accepted projects yet/)).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Detail unavailable');
  });
});
