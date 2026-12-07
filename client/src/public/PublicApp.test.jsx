import { fireEvent, render, screen } from '@testing-library/react';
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

describe('contractor directory on a phone', () => {
  it('labels every filter and narrows the approved list as the homeowner types', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/public/contractors') {
        return {
          contractors: [
            {
              id: 'c1',
              businessName: 'Alpha Interiors',
              areasServed: ['Indiranagar'],
              specialities: ['Kitchen'],
              yearsWorking: 5,
              photos: [],
              packages: [],
            },
            {
              id: 'c2',
              businessName: 'Beta Studio',
              areasServed: ['Whitefield'],
              specialities: ['Wardrobes'],
              yearsWorking: 3,
              photos: [],
              packages: [],
            },
          ],
        };
      }
      if (path.endsWith('/packages')) return { packages: [] };
      if (path.endsWith('/photos')) return { photos: [] };
      if (path === '/homeowner/saved-contractors') return { saved: [] };
      return {};
    });

    render(<PublicApp path="/contractors" />);

    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();
    expect(screen.getByLabelText('Area served')).toBeInTheDocument();
    expect(screen.getByLabelText('Speciality')).toBeInTheDocument();
    const search = screen.getByLabelText('Contractor name or speciality');

    fireEvent.change(search, { target: { value: 'Beta' } });

    expect(screen.getByText('Beta Studio')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Interiors')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        (content, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent.replace(/\s+/g, ' ').trim() === 'Showing 1 approved contractors'
      )
    ).toBeInTheDocument();
  });
});
