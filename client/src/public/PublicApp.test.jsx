import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api.js';
import { I18nProvider } from '../shared/i18n/I18nContext.jsx';
import PublicApp from './PublicApp.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

function renderPublic(path) {
  return render(
    <I18nProvider>
      <PublicApp path={path} />
    </I18nProvider>
  );
}

beforeEach(() => {
  window.scrollTo = vi.fn();
  api.mockResolvedValue({ contractors: [], packages: [], photos: [] });
});

describe('public payment wording', () => {
  it('describes company-collected milestone payments without overclaiming protection or payouts', () => {
    renderPublic('/');

    expect(screen.getByRole('link', { name: 'Contractor workspace' })).toHaveAttribute('href', '/contractor');
    expect(screen.queryByText(/Stay protected/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Safeguard/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Contractor Payout Portal/)).not.toBeInTheDocument();
    expect(screen.getByText(/Pay for interiors in stages/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Milestone payments are recorded by Continuous Craft/i).length).toBeGreaterThan(0);
    // The current flow is company-collected, not a direct UPI payment to the contractor.
    expect(screen.queryByText(/Pay by UPI/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pay the contractor directly/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/No intermediary/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Pay Continuous Craft/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Recorded by our team/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/nothing is approved automatically/i)).toBeInTheDocument();
  });
});

const directory = [
  {
    id: 'c1',
    businessName: 'Alpha Interiors',
    areasServed: ['Indiranagar'],
    specialities: ['Kitchen'],
    packageLevel: 'standard',
    verificationLevel: 1,
    yearsWorking: 5,
    photos: [],
    packages: [],
  },
  {
    id: 'c2',
    businessName: 'Beta Studio',
    areasServed: ['Whitefield'],
    specialities: ['Wardrobes'],
    packageLevel: 'premium',
    verificationLevel: 2,
    yearsWorking: 3,
    photos: [],
    packages: [],
  },
];

function mockDirectory({ pageSize = 12, rows = directory } = {}) {
  api.mockImplementation(async (path) => {
    const url = new URL(path, 'http://test.local');
    if (url.pathname === '/public/contractors') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const area = url.searchParams.get('area');
      const speciality = url.searchParams.get('speciality');
      const packageLevel = url.searchParams.get('packageLevel');
      const verificationLevel = Number(url.searchParams.get('verificationLevel') || 0);
      const page = Number(url.searchParams.get('page') || 1);
      const requestedPageSize = Number(url.searchParams.get('pageSize') || pageSize);
      const filtered = rows.filter((item) => {
        if (q && !item.businessName.toLowerCase().includes(q)) return false;
        if (area && !item.areasServed.includes(area)) return false;
        if (speciality && !item.specialities.includes(speciality)) return false;
        if (packageLevel && item.packageLevel !== packageLevel) return false;
        if (verificationLevel && item.verificationLevel < verificationLevel) return false;
        return true;
      });
      return {
        contractors: filtered.slice((page - 1) * requestedPageSize, page * requestedPageSize),
        page,
        pageSize: requestedPageSize,
        total: filtered.length,
        totalPages: Math.max(1, Math.ceil(filtered.length / requestedPageSize)),
        facets: {
          areas: ['Indiranagar', 'Whitefield'],
          specialities: ['Kitchen', 'Wardrobes'],
        },
      };
    }
    if (url.pathname.endsWith('/packages')) return { packages: [] };
    if (url.pathname.endsWith('/photos')) return { photos: [] };
    if (url.pathname === '/homeowner/saved-contractors') return { saved: [] };
    return {};
  });
}

describe('contractor directory on a phone', () => {
  it('labels every filter and narrows the approved list as the homeowner types', async () => {
    mockDirectory();
    renderPublic('/contractors');

    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();
    expect(screen.getByLabelText('Area served')).toBeInTheDocument();
    expect(screen.getByLabelText('Speciality')).toBeInTheDocument();
    expect(screen.getByLabelText('Package level')).toBeInTheDocument();
    expect(screen.getByLabelText('Verification level')).toBeInTheDocument();
    const search = screen.getByLabelText('Contractor name');

    fireEvent.change(search, { target: { value: 'Beta' } });

    expect(await screen.findByText('Beta Studio')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Alpha Interiors')).not.toBeInTheDocument());
    expect(
      screen.getByText(
        (content, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent.replace(/\s+/g, ' ').trim() === 'Showing 1 of 1 approved contractors'
      )
    ).toBeInTheDocument();
  });

  it('sends area, package level and page to the server instead of filtering only the loaded page', async () => {
    mockDirectory({ pageSize: 1 });
    renderPublic('/contractors');

    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Area served'), { target: { value: 'Whitefield' } });
    expect(await screen.findByText('Beta Studio')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Alpha Interiors')).not.toBeInTheDocument());

    const areaCall = api.mock.calls.map(([path]) => path).find((path) => path.includes('area=Whitefield'));
    expect(areaCall).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Area served'), { target: { value: 'all' } });
    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Package level'), { target: { value: 'standard' } });
    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();
    expect(screen.queryByText('Beta Studio')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Package level'), { target: { value: 'all' } });

    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText('Beta Studio')).toBeInTheDocument();
    expect(api.mock.calls.map(([path]) => path).some((path) => path.includes('page=2'))).toBe(true);
  });

  it('renders previews from the list response without per-contractor package or photo requests', async () => {
    mockDirectory({
      rows: [
        {
          ...directory[0],
          packages: [
            { id: 'pkg-1', level: 'standard', amount: 150000, priceBasis: '' },
          ],
          photos: [
            {
              id: 'photo-1',
              kind: 'portfolio',
              url: '/uploads/site.webp',
              caption: 'Kitchen site',
            },
          ],
        },
      ],
    });

    renderPublic('/contractors');

    expect(await screen.findByText('Alpha Interiors')).toBeInTheDocument();
    expect(screen.getByText('₹1,50,000')).toBeInTheDocument();
    const photos = screen.getAllByAltText('Kitchen site');
    expect(photos.length).toBeGreaterThan(0);
    expect(photos.every((photo) => photo.getAttribute('src') === '/uploads/site.webp')).toBe(true);

    const previewCalls = api.mock.calls
      .map(([path]) => path)
      .filter((path) => /\/public\/contractors\/[^/]+\/(packages|photos)$/.test(path));
    expect(previewCalls).toEqual([]);
  });

  it('never renders a phone number or WhatsApp link on a public contractor profile', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/public/contractors/c1') {
        return {
          contractor: {
            id: 'c1',
            businessName: 'Alpha Interiors',
            phone: '9876543210',
            areasServed: ['Indiranagar'],
            specialities: ['Kitchen'],
            verificationLevel: 1,
            yearsWorking: 5,
            packages: [],
            photos: [],
          },
        };
      }
      if (path.endsWith('/packages')) return { packages: [] };
      if (path.endsWith('/photos')) return { photos: [] };
      if (path.endsWith('/reviews')) return { reviews: [] };
      return {};
    });

    renderPublic('/contractors/c1');

    expect((await screen.findAllByText('Alpha Interiors')).length).toBeGreaterThan(0);
    expect(document.body.innerHTML).not.toContain('9876543210');
    expect(document.querySelector('a[href*="wa.me"]')).toBeNull();
  });
});
