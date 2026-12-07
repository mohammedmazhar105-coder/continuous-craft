import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(process.cwd(), 'src', 'index.css'), 'utf8');

describe('mobile layout contract', () => {
  it('targets phone-sized screens and prevents page-level horizontal scrolling', () => {
    expect(css).toMatch(/@media \(max-width: 640px\)/);
    expect(css).toMatch(/overflow-x:\s*hidden/);
  });

  it('gives every button and form control a 44px touch target', () => {
    expect(css).toMatch(/button,\s*\.cc-btn,\s*\.cc-btn-primary,\s*\.cc-btn-ghost\s*\{\s*min-height:\s*44px;/);
    expect(css).toMatch(/\.cc-input,\s*input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\),\s*select,\s*textarea\s*\{\s*min-height:\s*44px;/);
  });

  it('keeps small metadata text at 14px or larger on a phone', () => {
    expect(css).toMatch(/\.font-label-md,/);
    expect(css).toMatch(/\.font-label-subscript,/);
    expect(css).toMatch(/font-size:\s*0\.875rem !important/);
  });

  it('shows a visible focus ring for keyboard users', () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*3px solid/);
  });
});
