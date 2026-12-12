/**
 * Client-side navigation used by the public shell. Kept in one place so the
 * sign-in popup can replay the destination a visitor originally clicked.
 */
export function navigateTo(to) {
  if (typeof window === 'undefined') return;
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  if (to.includes('#')) {
    const id = to.split('#')[1];
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 0);
  }
}
