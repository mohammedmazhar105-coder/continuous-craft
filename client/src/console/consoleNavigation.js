// Maps notification deep links to console tabs. Individual panels read ids
// from the path so a link from a notification opens the exact record.

export function adminTabFromPath(path) {
  if (/^\/admin\/reviews\//.test(path)) return 'reviews';
  return 'overview';
}

export function reviewIdFromPath(path) {
  const match = String(path || '').match(/^\/admin\/reviews\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

export function contractorTabFromPath(path) {
  if (/^\/contractor\/messages\//.test(path) || path === '/contractor/messages') return 'messages';
  if (/^\/contractor\/notifications/.test(path)) return 'notifications';
  return 'profile';
}

export function messageIdFromPath(path) {
  const match = String(path || '').match(/^\/contractor\/messages\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}
