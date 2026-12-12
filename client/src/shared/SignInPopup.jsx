import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import AuthForm from './AuthForm.jsx';
import { navigateTo } from './navigation.js';

/**
 * Optional switch. When true, any click on the page except the popup, the
 * language switch and the Close button opens the popup for a logged-out
 * visitor. It stays false by default so public browsing keeps working.
 */
export const SIGNIN_POPUP_ON_ANY_CLICK = false;

const SignInContext = createContext(null);

const EXCLUDED_SELECTOR = '[data-cc-language-switch], [data-cc-signin-popup], [data-cc-signin-close]';

function isExcluded(target) {
  return Boolean(target?.closest?.(EXCLUDED_SELECTOR));
}

export function useSignIn() {
  const value = useContext(SignInContext);
  if (!value) throw new Error('useSignIn must be used inside SignInProvider');
  return value;
}

/**
 * Provides the shared auth state and the small sign-in popup. The popup reuses
 * the existing password login/register form and endpoints; every protected API
 * still enforces authentication on the server.
 */
export function SignInProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState(null);
  const triggerRef = useRef(null);
  const dialogRef = useRef(null);
  const checkingRef = useRef(null);

  const checkSession = useCallback(async () => {
    try {
      const me = await api('/auth/me');
      const next = me && me.role ? me : null;
      setSession(next);
      return next;
    } catch {
      setSession(null);
      return null;
    }
  }, []);

  const getSession = useCallback(async () => {
    if (session !== undefined) return session;
    if (!checkingRef.current) {
      checkingRef.current = checkSession().finally(() => {
        checkingRef.current = null;
      });
    }
    return checkingRef.current;
  }, [checkSession, session]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const restoreFocus = useCallback(() => {
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger && typeof trigger.focus === 'function') {
      window.setTimeout(() => trigger.focus(), 0);
    }
  }, []);

  const openPopup = useCallback((nextRequest = null) => {
    triggerRef.current = typeof document !== 'undefined' ? document.activeElement : null;
    setRequest(nextRequest);
    setOpen(true);
  }, []);

  const closePopup = useCallback(() => {
    setOpen(false);
    setRequest(null);
    restoreFocus();
  }, [restoreFocus]);

  const requireAuth = useCallback(async (nextRequest = null) => {
    const current = await getSession();
    if (current) {
      if (nextRequest?.run) return nextRequest.run(current);
      if (nextRequest?.to) {
        navigateTo(nextRequest.to);
      }
      return current;
    }
    openPopup(nextRequest);
    return null;
  }, [getSession, openPopup]);

  async function authenticated() {
    const current = await checkSession();
    const nextRequest = request;
    setOpen(false);
    setRequest(null);
    restoreFocus();
    if (nextRequest?.run) {
      await nextRequest.run(current);
    } else if (nextRequest?.to) {
      navigateTo(nextRequest.to);
    }
  }

  // Focus moves into the dialog, is trapped there, and Escape closes it.
  useEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const focusables = () => Array.from(
      dialog.querySelectorAll('a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])')
    ).filter((element) => element.getAttribute('aria-hidden') !== 'true');

    const firstField = dialog.querySelector('input, select, textarea');
    (firstField || focusables()[0] || dialog).focus();

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePopup();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closePopup, open]);

  // Keep the page behind the popup from scrolling while it is open.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Optional any-click mode. It only arms once we know the visitor is logged out.
  useEffect(() => {
    if (!SIGNIN_POPUP_ON_ANY_CLICK || session !== null || typeof document === 'undefined') {
      return undefined;
    }
    function onClick(event) {
      if (open || isExcluded(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      const authTarget = event.target?.closest?.('[data-cc-auth-target]')?.getAttribute('data-cc-auth-target');
      openPopup(authTarget ? { to: authTarget } : null);
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [open, openPopup, session]);

  return (
    <SignInContext.Provider value={{ session, getSession, requireAuth, openPopup, closePopup }}>
      {children}
      {open ? (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-inverse-surface/60 p-space-sm sm:items-center sm:p-space-md"
          data-cc-signin-popup=""
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePopup();
          }}
        >
          <div
            aria-labelledby="cc-signin-title"
            aria-modal="true"
            className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl bg-surface-container-lowest p-space-md shadow-xl sm:p-space-lg"
            ref={dialogRef}
            role="dialog"
            tabIndex={-1}
          >
            <div className="mb-space-sm flex items-start justify-between gap-space-sm">
              <div>
                <h2 className="font-headline-md text-on-surface" id="cc-signin-title">Sign in to continue</h2>
                <p className="mt-1 text-body-md text-on-surface-variant">
                  Use your Continuous Craft account, or create one with the same form.
                </p>
              </div>
              <button
                aria-label="Close sign in"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                data-cc-signin-close=""
                onClick={closePopup}
                type="button"
              >
                <span aria-hidden="true" className="text-[22px] leading-none">×</span>
              </button>
            </div>
            <AuthForm onAuthenticated={authenticated} />
          </div>
        </div>
      ) : null}
    </SignInContext.Provider>
  );
}
