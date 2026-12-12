import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api.js';
import PublicApp from './PublicApp.jsx';
import { I18nProvider } from '../shared/i18n/I18nContext.jsx';

vi.mock('../api.js', () => ({ api: vi.fn(), apiJson: vi.fn() }));

beforeEach(() => {
  window.scrollTo = vi.fn();
  window.localStorage.clear();
  document.documentElement.lang = 'en';
  api.mockResolvedValue({ contractors: [], packages: [], photos: [] });
});

describe('language switcher', () => {
  it('switches visible text per language and persists the choice', async () => {
    render(
      <I18nProvider>
        <PublicApp path="/" />
      </I18nProvider>
    );

    const en = screen.getByRole('button', { name: 'English' });
    const kn = screen.getByRole('button', { name: 'Kannada' });
    const hi = screen.getByRole('button', { name: 'Hindi' });

    // default English
    expect(en).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: /Pay for interiors in stages/i })).toBeInTheDocument();

    // switch to Kannada
    fireEvent.click(kn);
    expect(kn).toHaveAttribute('aria-pressed', 'true');
    expect(en).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { level: 1, name: /ಇಂಟೀರಿಯರ್‌ಗೆ ಹಂತ ಹಂತವಾಗಿ ಪಾವತಿಸಿ/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /Pay for interiors in stages/i })).not.toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem('cc_lang')).toBe('kn'));
    expect(document.documentElement.lang).toBe('kn');

    // switch to Hindi
    fireEvent.click(hi);
    expect(hi).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: /इंटीरियर के लिए चरणों में भुगतान करें/ })).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem('cc_lang')).toBe('hi'));
    expect(document.documentElement.lang).toBe('hi');

    // switch back to English
    fireEvent.click(en);
    expect(en).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: /Pay for interiors in stages/i })).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem('cc_lang')).toBe('en'));
    expect(document.documentElement.lang).toBe('en');
  });

  it('restores the saved language on load', () => {
    window.localStorage.setItem('cc_lang', 'hi');
    render(
      <I18nProvider>
        <PublicApp path="/" />
      </I18nProvider>
    );
    expect(screen.getByRole('button', { name: 'Hindi' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: /इंटीरियर के लिए चरणों में भुगतान करें/ })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('hi');
  });
});
