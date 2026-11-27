import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiJson } from '../api.js';
import ReviewsPanel from './Reviews.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  api.mockImplementation(async (path) => {
    if (path === '/homeowner/reviews/eligible') return { projects: [{ id: 'p1', title: 'Kitchen', contractorId: 'c1' }] };
    if (path === '/homeowner/reviews') return { reviews: [{ id: 'r1', rating: 4, comment: 'Good work', status: 'pending', published: false }] };
    return {};
  });
  apiJson.mockResolvedValue({});
});

describe('ReviewsPanel', () => {
  it('submits a review for an eligible completed project', async () => {
    render(<ReviewsPanel />);
    const reviewButton = await screen.findByRole('button', { name: 'Write review' });
    fireEvent.click(reviewButton);
    fireEvent.change(await screen.findByLabelText('Comment'), { target: { value: 'On time and clean' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for moderation' }));

    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/reviews', 'POST', {
        projectId: 'p1', contractorId: 'c1', rating: 5, comment: 'On time and clean',
      });
    });
    expect(await screen.findByText(/Review submitted for moderation/)).toBeInTheDocument();
  });

  it('allows editing only a pending or rejected review', async () => {
    render(<ReviewsPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit review' }));
    fireEvent.change(screen.getByLabelText('Comment'), { target: { value: 'Updated comment' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update review' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/reviews/r1', 'PUT', { rating: 4, comment: 'Updated comment' });
    });
  });

  it('shows empty states when nothing is eligible or submitted', async () => {
    api.mockImplementation(async () => ({ projects: [], reviews: [] }));
    render(<ReviewsPanel />);
    expect(await screen.findAllByText(/No completed projects are eligible for review/)).toHaveLength(1);
    expect(screen.getByText(/You have not submitted a review yet/)).toBeInTheDocument();
  });
});
