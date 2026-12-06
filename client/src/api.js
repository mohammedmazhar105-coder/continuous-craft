const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_COOKIE = 'cc_csrf';

function readCsrfToken() {
  if (typeof document === 'undefined') return null;
  const entry = document.cookie
    .split('; ')
    .find((item) => item.startsWith(`${CSRF_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1)) : null;
}

async function ensureCsrfToken() {
  if (readCsrfToken()) return;
  await fetch('/api/csrf', { credentials: 'include' });
}

async function parse(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

// Screens listen for this event so a session that becomes password-blocked
// mid-use is taken back to the forced password-change screen.
export const PASSWORD_CHANGE_EVENT = 'cc:password-change-required';

export async function api(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (UNSAFE_METHODS.has(method)) await ensureCsrfToken();

  const csrfToken = readCsrfToken();
  const response = await fetch(`/api${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(UNSAFE_METHODS.has(method) && csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      ...(options.headers || {}),
    },
  });

  const data = await parse(response);
  if (!response.ok) {
    if (data.code === 'PASSWORD_CHANGE_REQUIRED' && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(PASSWORD_CHANGE_EVENT));
    }
    throw new ApiError(data.message || data.error || `Request failed (${response.status})`, response.status, data.code);
  }
  return data;
}

export function apiJson(path, method, body) {
  return api(path, { method, body: JSON.stringify(body) });
}
