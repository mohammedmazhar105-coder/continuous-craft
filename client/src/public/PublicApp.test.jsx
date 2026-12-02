import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api.js';
import PublicApp from './PublicApp.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  window.scrollTo = vi.fn();
  api.mockResolvedValue({ contractors: [], packages: [], photos: [] });
});

describe('public payment wording', () => {
  it('describes direct staged UPI recording without overclaiming protection or payouts', () => {
    render(<PublicApp path="/" />);

    expect(screen.getByRole('link', { name: 'Contractor workspace' })).toHaveAttribute('href', '/contractor');
    expect(screen.queryByText(/Stay protected/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Safeguard/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Contractor Payout Portal/)).not.toBeInTheDocument();
    expect(screen.getByText(/Pay for interiors in stages/i)).toBeInTheDocument();
    expect(screen.getByText(/UPI references are recorded/i)).toBeInTheDocument();
  });
});
