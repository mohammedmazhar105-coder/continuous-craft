import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api.js';
import { SaveContractorButton, SavedContractorsPanel } from './SavedContractors.jsx';

vi.mock('../api.js', () => ({ api: vi.fn() }));

beforeEach(() => {
  api.mockImplementation(async () => ({
    saved: [{ id: 's1', contractorId: 'c1', contractor: { id: 'c1', businessName: 'Build Co' }, savedAt: '2026-11-20', quote: { amount: 250000, packageLevel: 'standard' } }],
  }));
});

describe('SavedContractors', () => {
  it('lists private saved contractors and saved quote information', async () => {
    render(<SavedContractorsPanel />);
    expect(await screen.findByText('Build Co')).toBeInTheDocument();
    expect(screen.getByText(/Saved quote:/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Saved · remove/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('unsaves a contractor through the DELETE endpoint', async () => {
    render(<SavedContractorsPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Saved · remove/ }));
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/homeowner/saved-contractors/c1', { method: 'DELETE' });
    });
    expect(await screen.findByText(/Contractor removed from saved list/)).toBeInTheDocument();
  });

  it('uses the public profile id for save buttons', () => {
    const onToggle = vi.fn();
    render(<SaveContractorButton contractorId="public-profile-7" savedIds={[]} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save contractor' }));
    expect(onToggle).toHaveBeenCalledWith('public-profile-7');
  });
});
