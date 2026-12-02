import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApp } from './ConsoleApp.jsx';
import { api } from '../api.js';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  window.history.pushState({}, '', '/admin/reviews/review-123');
  api.mockImplementation(async (path) => {
    if (path === '/admin/reviews') return { reviews: [] };
    if (path === '/admin/contractors') return { contractors: [] };
    if (path === '/admin/approval-queue') return { items: [] };
    if (path.startsWith('/admin/packages')) return { packages: [] };
    if (path.startsWith('/admin/photos')) return { photos: [] };
    return {};
  });
});

describe('admin review notification link', () => {
  it('opens the review moderation page instead of falling back to the overview', async () => {
    render(<AdminApp session={{ id: 'admin-1', name: 'Admin', role: 'admin' }} logout={vi.fn()} />);

    expect(await screen.findByText('Review moderation queue')).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/admin/reviews');
  });
});
