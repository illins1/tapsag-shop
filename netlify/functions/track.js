// Anonymous daily counts by traffic source. No cookies, IPs, names or gift ids are stored.
// POST {event, src} adds one. GET with the owner key returns the last 30 days.
// Counts are approximate (two taps in the same instant can count once).
const { isOwner } = require('./_sms');
const { withStore } = require('./_store');

const EVENTS = ['visit', 'gift_open', 'gift_created', 'pass_create', 'pass_share', 'pass_text', 'pass_email', 'pass_copy', 'start_visit', 'start_cta'];
const SOURCES = ['direct', 'instagram', 'tiktok', 'youtube', 'facebook', 'x', 'linkedin', 'gift', 'start', 'other'];

// Only the Command Center page may read counts from another origin, and only with the owner key.
const DASHBOARD = 'https://illins1.github.io';

exports.handler = async (event) => {
  const cors = (event.headers && event.headers.origin) === DASHBOARD
    ? { 'Access-Control-Allow-Origin': DASHBOARD, 'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'X-Owner-Key', Vary: 'Origin' }
    : {};
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod === 'GET') {
    if (!isOwner(event)) return { statusCode: 401, headers: cors, body: 'Not allowed' };
    const days = {};
    await withStore(event, async (s) => {
      for (let i = 0; i < 30; i++) {
        const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
        const rec = await s.get('stats-' + d, { type: 'json' });
        if (rec) days[d] = rec;
      }
    });
    return { statusCode: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(days) };
  }
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  let b;
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return { statusCode: 400, body: '' }; }
  if (!b || !EVENTS.includes(b.event)) return { statusCode: 400, body: '' };
  const src = SOURCES.includes(b.src) ? b.src : 'other';
  try {
    await withStore(event, async (s) => {
      const key = 'stats-' + new Date().toISOString().slice(0, 10);
      const rec = (await s.get(key, { type: 'json' })) || {};
      const k = b.event + ':' + src;
      rec[k] = (rec[k] || 0) + 1;
      await s.setJSON(key, rec);
    });
  } catch (e) { console.warn('track:', e && e.message); }
  return { statusCode: 204, body: '' };
};
