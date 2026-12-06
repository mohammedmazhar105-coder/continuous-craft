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
    throw new Error(data.message || data.error || `Request failed (${response.status})`);
  }
  return data;
}

export function apiJson(path, method, body) {
  return api(path, { method, body: JSON.stringify(body) });
}
