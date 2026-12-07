import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuoteTable } from './HomeownerApp.jsx';

function quote(overrides = {}) {
  return {
    id: 'q1',
    amount: 250000,
    labourCost: 100000,
    materialCost: 150000,
    materialBrand: 'Century',
    materialSpecification: 'BWP plywood',
    plywoodGrade: 'BWP',
    laminateSpecification: 'Matte',
    hardwareSpecification: 'Hettich',
    warranty: '12 months',
    exclusions: ['Painting'],
    estimatedDuration: '30 days',
    proposedStages: [{ name: 'Carcass', amount: 125000 }],
    validUntil: '2026-12-31',
    packageLevel: 'standard',
    homeownerDecision: 'pending',
    contractor: { businessName: 'Alpha Interiors', verificationLevel: 2 },
    ...overrides,
  };
}

function renderTable(quotes, extra = {}) {
  const handlers = {
    onSelect: vi.fn(),
    onClarify: vi.fn(),
    onClarifyMessage: vi.fn(),
    onDecline: vi.fn(),
  };
  const view = render(
    <QuoteTable
      brief={{}}
      busy={false}
      clarification={null}
      quotes={quotes}
      {...handlers}
      {...extra}
    />
  );
  return { ...view, ...handlers };
}

describe('QuoteTable mobile comparison', () => {
  it('renders each quote as a card instead of a horizontally scrolling table', () => {
    const { container } = renderTable([
      quote(),
      quote({ id: 'q2', contractor: { businessName: 'Beta Studio', verificationLevel: 1 } }),
    ]);

    expect(container.querySelector('table')).toBeNull();
    expect(screen.getByRole('article', { name: 'Quotation from Alpha Interiors' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Quotation from Beta Studio' })).toBeInTheDocument();
    expect(screen.getAllByText('Total').length).toBe(2);
    expect(screen.getAllByText('Warranty').length).toBe(2);
  });

  it('keeps the compare, select and decline actions per quote', () => {
    const { onSelect, onClarify, onDecline } = renderTable([quote()]);
    const card = screen.getByRole('article', { name: 'Quotation from Alpha Interiors' });

    fireEvent.click(within(card).getByRole('button', { name: 'Ask clarification' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Select' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Decline' }));

    expect(onClarify).toHaveBeenCalledWith('q1');
    expect(onSelect).toHaveBeenCalledWith('q1');
    expect(onDecline).toHaveBeenCalledWith('q1');
  });

  it('labels the clarification box with the contractor name and sends the question', () => {
    const { onClarify } = renderTable([quote()], {
      clarification: { quoteId: 'q1', message: 'Is the plywood BWP?' },
    });

    const box = screen.getByLabelText('Question for Alpha Interiors');
    expect(box).toHaveValue('Is the plywood BWP?');
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }));

    expect(onClarify).toHaveBeenCalledWith('q1', true);
  });

  it('keeps the existing empty state when no approved quotes are available', () => {
    renderTable([]);
    expect(screen.getByText('No approved quotations are available for this brief yet.')).toBeInTheDocument();
  });
});
