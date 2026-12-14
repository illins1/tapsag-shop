// Link preview for /g/* gift links. Generic on purpose: the sender's photo, names
// and note are never exposed to preview crawlers.
const TITLE = 'You have a Scripture gift | TAPSAG';
const DESC = 'Open it to see the photo or video, verse and personal note.';

export function rewrite(html, url) {
  const set = (h, attr, name, value) =>
    h.replace(new RegExp(`(<meta ${attr}="${name}" content=")[^"]*(")`), `$1${value}$2`);
  html = set(html, 'property', 'og:title', TITLE);
  html = set(html, 'property', 'og:description', DESC);
  html = set(html, 'name', 'twitter:title', TITLE);
  html = set(html, 'name', 'twitter:description', DESC);
  const safe = url.replace(/[^A-Za-z0-9:\/._-]/g, '');
  return html.replace('<meta property="og:title"', `<meta property="og:url" content="${safe}">\n<meta property="og:title"`);
}

export default async (request, context) => {
  const res = await context.next();
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;
  const u = new URL(request.url);
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  headers.delete('etag');
  return new Response(rewrite(await res.text(), u.origin + u.pathname), { status: res.status, headers });
};

export const config = { path: '/g/*', onError: 'bypass' };
