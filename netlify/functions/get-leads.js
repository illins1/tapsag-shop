// get-leads.js — owner-only. Powers the Command Center "TAPSAG Funnel" page.
// GET            -> all leads, newest first, plus counts.
// POST {id,status} / {id,note} / {id,action:"delete"} -> update one lead.
// The OWNER_KEY stays server-side; the Command Center sends it in the X-Owner-Key header.
const { withStore } = require('./_store');
const { isOwner } = require('./_sms');
const { STATUSES, clean } = require('./_leads');

const DASHBOARD = 'https://illins1.github.io';

exports.handler = async (event) => {
  const cors = (event.headers && event.headers.origin) === DASHBOARD
    ? { 'Access-Control-Allow-Origin': DASHBOARD, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Owner-Key', 'Access-Control-Max-Age': '600', Vary: 'Origin' }
    : {};
  const out = (statusCode, obj) => ({ statusCode, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) });

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (!isOwner(event)) return out(401, { error: 'Not allowed' });

  try {
    if (event.httpMethod === 'GET') {
      const leads = await withStore(event, async (s) => {
        const { blobs } = await s.list({ prefix: 'lead-' });
        const list = [];
        for (const b of blobs) {
          if (!/^lead-l_[A-Za-z0-9]+$/.test(b.key)) continue; // skips the email-dedupe keys
          const rec = await s.get(b.key, { type: 'json' });
          if (rec) list.push(rec);
        }
        return list;
      });
      leads.sort((a, b) => String(b.created).localeCompare(String(a.created)));
      const counts = { total: leads.length, sender: 0, church: 0 };
      STATUSES.forEach((st) => { counts[st] = 0; });
      leads.forEach((l) => { counts[l.type] = (counts[l.type] || 0) + 1; counts[l.status] = (counts[l.status] || 0) + 1; });
      return out(200, { leads, counts });
    }

    if (event.httpMethod === 'POST') {
      let b;
      try { b = JSON.parse(event.body || '{}'); } catch (e) { return out(400, { error: 'Invalid request' }); }
      if (!b || !/^l_[A-Za-z0-9]+$/.test(String(b.id || ''))) return out(400, { error: 'Bad lead id' });
      const key = 'lead-' + b.id;
      const result = await withStore(event, async (s) => {
        const lead = await s.get(key, { type: 'json' });
        if (!lead) return 404;
        if (b.action === 'delete') {
          await s.delete(key);
          // Also drop the email-dedupe pointer so a person can sign up again later.
          const { emailKey } = require('./_leads');
          await s.delete(emailKey(lead.type, lead.email));
          return 200;
        }
        if (b.status !== undefined) {
          if (!STATUSES.includes(b.status)) return 400;
          lead.status = b.status;
        }
        const note = clean(b.note, 500);
        if (note) { lead.notes = (lead.notes || []).concat({ at: new Date().toISOString(), text: note }).slice(-20); }
        lead.updated = new Date().toISOString();
        await s.setJSON(key, lead);
        return 200;
      });
      if (result !== 200) return out(result, { error: result === 404 ? 'Lead not found' : 'Bad request' });
      return out(200, { ok: true });
    }
    return out(405, { error: 'Method not allowed' });
  } catch (e) {
    console.error('get-leads error:', e && e.message);
    return out(500, { error: 'Could not load leads' });
  }
};
