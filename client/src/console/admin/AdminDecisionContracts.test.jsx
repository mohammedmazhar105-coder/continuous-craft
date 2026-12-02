import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiJson } from '../../api.js';
import AdminVerification from './AdminVerification.jsx';
import AdminIssues from './AdminIssues.jsx';
import { ISSUE_DECISIONS, VERIFICATION_DECISIONS } from './decisionValues.js';

vi.mock('../../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  api.mockImplementation(async (path) => {
    if (path.startsWith('/admin/issues')) {
      return { issues: [{ id: 'i1', title: 'Finish issue', status: 'open', projectId: 'p1' }] };
    }
    if (path.startsWith('/admin/projects/')) return {};
    if (path.includes('/history')) return { history: [] };
    if (path.startsWith('/admin/verification')) {
      return { contractors: [{ id: 'c1', businessName: 'Verify Interiors', verificationLevel: 1, approvalStatus: 'pending' }] };
    }
    return {};
  });
  apiJson.mockResolvedValue({});
});

describe('admin verification decision form', () => {
  it('uses the server enum values as its single source of labels and values', () => {
    expect(VERIFICATION_DECISIONS.map((option) => option.value)).toEqual(['approved', 'rejected', 'info_requested']);
  });

  it.each(VERIFICATION_DECISIONS.map((option) => [option.label, option.value]))(
    'submits %s as %s',
    async (label, value) => {
      render(<AdminVerification />);
      fireEvent.click(await screen.findByRole('button', { name: /Verify Interiors/ }));
      fireEvent.change(await screen.findByLabelText('Verification decision'), { target: { value } });
      if (value !== 'approved') {
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Checked by admin' } });
      }
      fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));

      await waitFor(() => {
        expect(apiJson).toHaveBeenCalledWith('/admin/verification/contractors/c1', 'POST', expect.objectContaining({ decision: value }));
      });
    }
  );
});

describe('admin issue decision form', () => {
  it('uses the server enum values as its single source of labels and values', () => {
    expect(ISSUE_DECISIONS.map((option) => option.value)).toEqual(['fix_recheck', 'part_payment', 'cancel_stage']);
  });

  it('defaults to fix_recheck', async () => {
    render(<AdminIssues />);
    fireEvent.click(await screen.findByRole('button', { name: /Finish issue/ }));
    expect(screen.getByLabelText('Issue decision')).toHaveValue('fix_recheck');
  });

  it.each(ISSUE_DECISIONS.map((option) => [option.label, option.value]))(
    'submits %s as %s',
    async (label, value) => {
      render(<AdminIssues />);
      fireEvent.click(await screen.findByRole('button', { name: /Finish issue/ }));
      fireEvent.change(await screen.findByLabelText('Issue decision'), { target: { value } });
      fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Agreed correction' } });
      if (value === 'part_payment') {
        fireEvent.change(screen.getByLabelText('Part payment amount'), { target: { value: '1500' } });
      }
      fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));

      await waitFor(() => {
        expect(apiJson).toHaveBeenCalledWith('/admin/issues/i1/decision', 'POST', expect.objectContaining({ decision: value }));
      });
    }
  );
});
