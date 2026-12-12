import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiJson } from '../api.js';
import { I18nProvider } from '../shared/i18n/I18nContext.jsx';
import PublicApp from './PublicApp.jsx';
import { SIGNIN_POPUP_ON_ANY_CLICK } from '../shared/SignInPopup.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

const EMPTY_DIRECTORY = {
  contractors: [],
  page: 1,
  pageSize: 12,
  total: 0,
  totalPages: 1,
  facets: { areas: [], specialities: [] },
};

function mockLoggedOut() {
  api.mockImplementation(async (path) => {
    if (path === '/auth/me') throw new Error('Authentication required');
    if (path === '/public/contractors') return EMPTY_DIRECTORY;
    if (path === '/homeowner/saved-contractors') throw new Error('Authentication required');
    return {};
  });
}

function renderPublicApp() {
  return render(
    <I18nProvider>
      <PublicApp path="/" />
    </I18nProvider>
  );
}

function protectedLink(target) {
  return screen.getAllByRole('link').find((link) => link.getAttribute('data-cc-auth-target') === target);
}

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  window.scrollTo = vi.fn();
  window.localStorage.clear();
  api.mockReset();
  apiJson.mockReset();
});

describe('public sign-in popup', () => {
  it('is off by default for ordinary page clicks', () => {
    expect(SIGNIN_POPUP_ON_ANY_CLICK).toBe(false);
  });

  it('opens for a logged-out protected action and does not navigate', async () => {
    mockLoggedOut();
    const user = userEvent.setup();
    renderPublicApp();

    await user.click(protectedLink('/contractor'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName('Sign in to continue');
    expect(within(dialog).getAllByRole('button', { name: 'Sign in' }).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByRole('button', { name: 'Create account' }).length).toBeGreaterThan(0);
    expect(window.location.pathname).toBe('/');
  });

  it('does not open when the visitor clicks the language switch', async () => {
    mockLoggedOut();
    const user = userEvent.setup();
    renderPublicApp();

    await waitFor(() => expect(api).toHaveBeenCalledWith('/auth/me'));
    const languageSwitch = document.querySelector('[data-cc-language-switch]');
    const languageButton = languageSwitch.querySelector('button');
    await user.click(languageButton);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('leaves a logged-in visitor alone and follows the protected link', async () => {
    api.mockImplementation(async (path) => {
      if (path === '/auth/me') return { role: 'homeowner', email: 'asha@example.com' };
      if (path === '/public/contractors') return EMPTY_DIRECTORY;
      if (path === '/homeowner/saved-contractors') return { saved: [] };
      return {};
    });
    const user = userEvent.setup();
    renderPublicApp();

    await user.click(protectedLink('/contractor'));

    await waitFor(() => expect(window.location.pathname).toBe('/contractor'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes with Close, Escape and an outside click, and returns focus to the trigger', async () => {
    mockLoggedOut();
    const user = userEvent.setup();
    renderPublicApp();
    const trigger = protectedLink('/contractor');

    await user.click(trigger);
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Close sign in' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.click(trigger);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(trigger);
    dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(dialog.parentElement);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('takes the visitor to the intended page after signing in', async () => {
    let signedIn = false;
    api.mockImplementation(async (path) => {
      if (path === '/auth/me') {
        if (!signedIn) throw new Error('Authentication required');
        return { role: 'homeowner', email: 'asha@example.com' };
      }
      if (path === '/public/contractors') return EMPTY_DIRECTORY;
      if (path === '/homeowner/saved-contractors') {
        if (!signedIn) throw new Error('Authentication required');
        return { saved: [] };
      }
      return {};
    });
    apiJson.mockImplementation(async (path) => {
      if (path === '/auth/login') {
        signedIn = true;
        return { role: 'homeowner' };
      }
      return {};
    });

    const user = userEvent.setup();
    renderPublicApp();

    await user.click(protectedLink('/contractor'));
    const dialog = await screen.findByRole('dialog');
    const form = dialog.querySelector('form');

    await user.type(within(form).getByLabelText('Email'), 'asha@example.com');
    await user.type(within(form).getByLabelText('Password'), 'secret123');
    await user.click(within(form).getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/auth/login', 'POST', {
      email: 'asha@example.com',
      password: 'secret123',
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(window.location.pathname).toBe('/contractor'));
  });
});
