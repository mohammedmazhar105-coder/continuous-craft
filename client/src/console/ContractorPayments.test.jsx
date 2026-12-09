import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api.js';
import ContractorPayments from './ContractorPayments.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  api.mockResolvedValue({
    payments: [{ id: 'pay-1', amount: 12000, status: 'recorded', upiRef: 'REF-1', milestoneTitle: 'Stage 1', projectId: 'p-1', createdAt: '2026-11-20T10:00:00.000Z' }],
  });
});

describe('ContractorPayments', () => {
  it('renders payment records with company-collected wording', async () => {
    render(<ContractorPayments />);
    expect((await screen.findAllByText(/12,000/)).length).toBeGreaterThan(0);
    expect(screen.getByText('REF-1')).toBeInTheDocument();
    expect(screen.getAllByText(/Continuous Craft records the receipt/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/contractor fee/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Nothing is released or refunded automatically/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Confirm payment/i)).not.toBeInTheDocument();
  });
});
