import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ContractorPlatformTermsGate from './ContractorPlatformTermsGate.jsx';

const apiMock = vi.fn();
const apiJsonMock = vi.fn();
vi.mock('../api.js', () => ({ api: (...a) => apiMock(...a), apiJson: (...a) => apiJsonMock(...a) }));

describe('ContractorPlatformTermsGate', () => {
  beforeEach(() => { apiMock.mockReset(); apiJsonMock.mockReset(); });

  it('shows terms and records one-time acceptance', async () => {
    apiMock.mockResolvedValue({ accepted: false, version: '2026-12-09' });
    apiJsonMock.mockResolvedValue({ accepted: true, acceptedVersion: '2026-12-09', acceptedAt: '2026-12-09T00:00:00Z' });
    const onAccepted = vi.fn();
    render(<ContractorPlatformTermsGate onAccepted={onAccepted} />);

    expect(await screen.findByText('Contractor platform terms')).toBeInTheDocument();
    expect(screen.getByText(/Version: 2026-12-09/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept platform terms' }));

    await waitFor(() => expect(apiJsonMock).toHaveBeenCalledWith('/contractor/platform-terms/accept', 'POST', {}));
    expect(onAccepted).toHaveBeenCalled();
  });

  it('renders nothing when already accepted', async () => {
    apiMock.mockResolvedValue({ accepted: true, version: '2026-12-09', acceptedAt: '2026-12-09T00:00:00Z' });
    const { container } = render(<ContractorPlatformTermsGate onAccepted={() => {}} />);
    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});