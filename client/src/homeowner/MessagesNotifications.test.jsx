import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiJson } from '../api.js';
import { MessagesPanel, NotificationsPanel } from './MessagesNotifications.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  api.mockImplementation(async (path) => {
    if (path === '/homeowner/saved-contractors') return { saved: [{ contractorId: 'c-99' }] };
    if (path === '/homeowner/messages') return { threads: [{ id: 't1', subject: 'Kitchen quote' }] };
    if (path === '/homeowner/messages/t1') return { messages: [{ id: 'm1', senderRole: 'contractor', body: 'Hello', createdAt: '2026-11-20' }] };
    if (path === '/homeowner/notifications') return { items: [{ id: 'n1', title: 'Proof uploaded', read: false }], unreadCount: 1 };
    if (path === '/homeowner/notifications/preferences') return { preferences: { inApp: true, email: false } };
    if (path === '/contractor/messages') return { threads: [{ id: 'ct1', subject: 'Homeowner thread' }] };
    if (path === '/contractor/messages/ct1') return { messages: [{ id: 'cm1', senderRole: 'homeowner', body: 'Hello contractor', createdAt: '2026-11-20' }] };
    if (path === '/contractor/notifications') return { items: [{ id: 'cn1', title: 'New homeowner message', link: '/contractor/messages/ct1', read: false }], unreadCount: 1 };
    if (path === '/contractor/notifications/preferences') return { preferences: { inApp: true } };
    return {};
  });
  apiJson.mockResolvedValue({});
});

describe('MessagesPanel', () => {
  it('sends the public contractor profile id when starting a thread', async () => {
    render(<MessagesPanel />);
    fireEvent.change(await screen.findByLabelText(/Public contractor profile id/), { target: { value: 'c-99' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Kitchen' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Please confirm the scope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start thread' }));

    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/messages', 'POST', {
        contractorId: 'c-99', subject: 'Kitchen', body: 'Please confirm the scope',
      });
    });
    expect(await screen.findByText(/Thread created/)).toBeInTheDocument();
  });

  it('marks a thread as read using the existing endpoint', async () => {
    render(<MessagesPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Kitchen quote/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as read' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/messages/t1/read', 'POST', {});
    });
  });

  it('uses contractor endpoints and does not offer a contractor-initiated thread form', async () => {
    render(<MessagesPanel role="contractor" initialThreadId="ct1" />);
    expect(await screen.findByRole('button', { name: /Homeowner thread/ })).toBeInTheDocument();
    expect(await screen.findByText(/Hello contractor/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start thread' })).not.toBeInTheDocument();
    expect(api).toHaveBeenCalledWith('/contractor/messages');
    expect(api).toHaveBeenCalledWith('/contractor/messages/ct1');
  });
});

describe('NotificationsPanel', () => {
  it('renders in-app-only notice, unread count and mark-all action', async () => {
    render(<NotificationsPanel />);
    expect(await screen.findByText(/Proof uploaded/)).toBeInTheDocument();
    expect(screen.getByText(/No WhatsApp, SMS or email delivery is claimed/)).toBeInTheDocument();
    expect(screen.getByText(/Unread: 1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/homeowner/notifications/read-all', 'POST', {});
    });
  });

  it('shows an empty state when there are no notifications', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/homeowner/notifications') return { items: [], unreadCount: 0 };
      if (path === '/homeowner/notifications/preferences') return { preferences: {} };
      return {};
    });
    render(<NotificationsPanel />);
    expect(await screen.findByText(/No notifications yet/)).toBeInTheDocument();
  });

  it('opens role-valid contractor message links', async () => {
    const onNavigate = vi.fn();
    render(<NotificationsPanel role="contractor" onNavigate={onNavigate} />);
    expect(await screen.findByText(/New homeowner message/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open linked action' }));
    expect(onNavigate).toHaveBeenCalledWith('/contractor/messages/ct1');
  });
});
