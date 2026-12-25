/** Validate media/link URLs entered through content management. */
export function validateMediaUrl(value) {
  const input = String(value ?? '').trim();
  if (!input) return '';
  if (/[\u0000-\u001f\u007f]/.test(input)) return null;

  if (input.startsWith('/uploads/')) {
    const pathPart = input.split('?', 1)[0];
    const segments = pathPart.split('/');
    const safePath = /^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pathPart)
      && !segments.some(segment => segment === '.' || segment === '..')
      && !pathPart.includes('..');
    const safeQuery = !input.includes('?') || /^\?[^\s#]*$/.test(input.slice(input.indexOf('?')));
    return safePath && safeQuery ? input : null;
  }

  try {
    const authority = input.match(/^https?:\/\/([^/?#]*)/i)?.[1] || '';
    if (authority.includes('@')) return null;
    const url = new URL(input);
    if ((url.protocol === 'https:' || url.protocol === 'http:')
      && Boolean(url.hostname)
      && !url.username
      && !url.password) return input;
  } catch {}
  return null;
}
