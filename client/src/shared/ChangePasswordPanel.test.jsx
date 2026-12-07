import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiJson } from '../api.js';
import { ChangePasswordPanel, ChangePasswordScreen } from './ChangePasswordPanel.jsx';
import { Pagination } from './DashboardUI.jsx';

vi.mock('../api.js', () => ({ apiJson: vi.fn() }));

function fillPasswords({ current, next, confirm }) {
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: confirm } });
}

beforeEach(() => {
  apiJson.mockResolvedValue({});
});

describe('ChangePasswordPanel', () => {
  it('rejects a new password shorter than eight characters without calling the API', () => {
    render(<ChangePasswordPanel />);
    fillPasswords({ current: 'oldpass123', next: 'short', confirm: 'short' });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));

    expect(screen.getByText('The new password must be at least 8 characters.')).toBeInTheDocument();
    expect(apiJson).not.toHaveBeenCalled();
  });

  it('rejects a confirmation that does not match the new password', () => {
    render(<ChangePasswordPanel />);
    fillPasswords({ current: 'oldpass123', next: 'newpass123', confirm: 'newpass124' });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));

    expect(screen.getByText('The new password and confirmation do not match.')).toBeInTheDocument();
    expect(apiJson).not.toHaveBeenCalled();
  });

  it('rejects reusing the current password', () => {
    render(<ChangePasswordPanel />);
    fillPasswords({ current: 'samepass123', next: 'samepass123', confirm: 'samepass123' });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));

    expect(screen.getByText('The new password must be different from the current password.')).toBeInTheDocument();
    expect(apiJson).not.toHaveBeenCalled();
  });

  it('posts the current and new password and confirms that other sessions were signed out', async () => {
    const onChanged = vi.fn();
    render(<ChangePasswordPanel onChanged={onChanged} />);
    fillPasswords({ current: 'oldpass123', next: 'newpass123', confirm: 'newpass123' });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));

    await waitFor(() => {
      expect(apiJson).toHaveBeenCalledWith('/auth/change-password', 'POST', {
        currentPassword: 'oldpass123',
        newPassword: 'newpass123',
      });
    });
    expect(await screen.findByText(/Password updated\. Other sessions for this account were signed out\./))
      .toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it('surfaces a server error such as a wrong current password', async () => {
    apiJson.mockRejectedValue(new Error('Current password is incorrect.'));
    render(<ChangePasswordPanel />);
    fillPasswords({ current: 'wrongpass123', next: 'newpass123', confirm: 'newpass123' });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));

    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();
  });
});

describe('ChangePasswordScreen (forced change)', () => {
  it('explains the temporary password and shows the signed-in email', () => {
    render(<ChangePasswordScreen session={{ email: 'admin@test.local' }} />);

    expect(screen.getByRole('heading', { name: 'Set a new password' })).toBeInTheDocument();
    expect(screen.getByText(/admin@test\.local/)).toBeInTheDocument();
    expect(screen.getByText(/A temporary password was issued for this account\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeInTheDocument();
  });

  it('offers a sign-out control when a logout handler is provided', () => {
    const logout = vi.fn();
    render(<ChangePasswordScreen session={{ email: 'admin@test.local' }} logout={logout} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalled();
  });
});

describe('Pagination', () => {
  it('reports the current page and total, and requests the neighbouring pages', () => {
    const onPageChange = vi.fn();
    render(
      <Pagination
        pagination={{ page: 2, totalPages: 3, total: 25 }}
        onPageChange={onPageChange}
      />
    );

    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    expect(screen.getByText(/25 records/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(onPageChange.mock.calls).toEqual([[3], [1]]);
  });

  it('disables navigation for a single page and while loading', () => {
    const { rerender } = render(
      <Pagination pagination={{ page: 1, totalPages: 1, total: 4 }} onPageChange={vi.fn()} />
    );
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    rerender(
      <Pagination pagination={{ page: 2, totalPages: 3, total: 25 }} loading onPageChange={vi.fn()} />
    );
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('uses the singular label for one record and renders nothing without a total', () => {
    const { container, rerender } = render(
      <Pagination pagination={{ page: 1, totalPages: 1, total: 1 }} onPageChange={vi.fn()} />
    );
    expect(screen.getByText(/1 record$/)).toBeInTheDocument();

    rerender(<Pagination pagination={null} onPageChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
