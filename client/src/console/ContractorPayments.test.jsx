import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiJson } from '../api.js';
import ContractorPayments from './ContractorPayments.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

const payment = (id, confirmation = null) => ({
  id,
  amount: 12000,
  status: 'recorded',
  upiRef: `UPI-${id}`,
  milestoneTitle: 'Stage 1',
  projectId: 'p-1',
  createdAt: '2026-11-20T10:00:00.000Z',
  confirmation,
});

beforeEach(() => {
  api.mockImplementation(async () => ({
    payments: [payment('pay-1'), payment('pay-2', { id: 'c-2', note: 'Reference matched', createdAt: '2026-11-21' })],
  }));
  apiJson.mockResolvedValue({ confirmation: { id: 'c-1' }, created: true });
});

describe('ContractorPayments', () => {
  it('renders contractor-scoped UPI references and confirmation state', async () => {
    render(<ContractorPayments />);
    expect((await screen.findAllByText('₹12,000')).length).toBe(2);
    expect(screen.getAllByText('UPI-pay-1').length).toBeGreaterThan(0);
    expect(screen.getByText(/Confirmed · Reference matched/)).toBeInTheDocument();
    expect(screen.getByText(/does not move money/)).toBeInTheDocument();
    expect(screen.getByText(/no escrow and no automatic settlement/)).toBeInTheDocument();
  });

  it('acknowledges a payment with only a note and without updating payment or fee records', async () => {
    render(<ContractorPayments />);
    fireEvent.change(await screen.findByLabelText('Confirmation note for payment pay-1'), {
      target: { value: 'Reference matched' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm payment pay-1' }));

    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/contractor/payments/pay-1/confirm', 'POST', {
        note: 'Reference matched',
      });
    });
    expect(await screen.findByText(/No funds were moved/)).toBeInTheDocument();
  });

  it('shows an empty state when no payment references exist', async () => {
    api.mockResolvedValueOnce({ payments: [] });
    render(<ContractorPayments />);
    expect(await screen.findByText(/No payment references have been recorded yet/)).toBeInTheDocument();
  });
});
