import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import HomeownerDashboard from './HomeownerDashboard.jsx';

const summary = {
  account: { name: 'Asha Rao', email: 'asha@example.com', phone: '9000000001' },
  activeProjects: [{
    id: 'p1', reference: 'CC-1001', title: 'Kitchen', contractorName: 'Build Co',
    status: 'active', agreedAmount: 250000, nextMilestone: 'Carcass proof',
  }],
  awaitingAction: [{ id: 'a1', type: 'milestone', title: 'Review proof', projectId: 'p1' }],
  quotesAwaitingDecision: [{ id: 'q1', contractorName: 'Build Co', amount: 250000, validUntil: '2026-12-01' }],
  upcomingMilestones: [{ id: 'm1', title: 'Carcass proof', projectId: 'p1', dueDate: '2026-12-02' }],
  recentActivity: [{ id: 'e1', description: 'Proof uploaded', actorName: 'Build Co', actorRole: 'contractor', changedAt: '2026-11-20' }],
  unreadNotifications: [{ id: 'n1', title: 'Proof ready for review', createdAt: '2026-11-21' }],
  support: { message: 'Record project issues for team review.' },
};

describe('HomeownerDashboard', () => {
  it('renders API-derived values and routes actions', () => {
    const onNavigate = vi.fn();
    const onReload = vi.fn();
    render(<HomeownerDashboard session={{ email: 'asha@example.com' }} summary={summary} loading={false} error="" onReload={onReload} onNavigate={onNavigate} />);

    expect(screen.getByText('Welcome, Asha Rao')).toBeInTheDocument();
    expect(screen.getByText(/CC-1001/)).toBeInTheDocument();
    expect(screen.getByText(/Proof ready for review/)).toBeInTheDocument();
    expect(screen.getByText(/Build Co · contractor/)).toBeInTheDocument();
    expect(screen.getByText(/Notifications are in-app only/)).toBeInTheDocument();
    expect(screen.getByText(/Record project issues for team review/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Review action' }));
    expect(onNavigate).toHaveBeenCalledWith('projectsWorkspace', { projectId: 'p1' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Refresh' })[0]);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('shows loading and error states without inventing data', () => {
    const { rerender } = render(<HomeownerDashboard summary={null} loading error="" />);
    expect(screen.getByText(/Loading dashboard/)).toHaveAttribute('role', 'status');
    expect(screen.queryByText(/CC-1001/)).not.toBeInTheDocument();

    rerender(<HomeownerDashboard summary={null} loading={false} error="Network unavailable" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Network unavailable');
  });

  it('shows empty states for empty API arrays', () => {
    render(<HomeownerDashboard summary={{}} loading={false} error="" />);
    expect(screen.getAllByText(/No active projects recorded/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Nothing is awaiting your action/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/No quotes are awaiting a decision/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/No unread notifications/).length).toBeGreaterThan(0);
  });
});
