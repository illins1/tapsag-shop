// save-lead.js — public form endpoint behind tapsag.shop/start.
// Two lead types: "sender" (first-gift funnel) and "church" (TAPSAG for Churches interest).
// Safety: strict validation and length limits, hidden honeypot field, per-visitor rate limit,
// consent required, duplicate emails are merged (not re-notified), no IPs stored.
// The lead is saved FIRST; email problems never lose a lead.
const crypto = require('crypto');
const { withStore } = require('./_store');
const { normalizePhone } = require('./_sms');
const { TYPES, EMAIL_RE, clean, emailKey, sendResend, ownerEmail, leadConfirmEmail } = require('./_leads');

const MAX_PER_HOUR = 6;
const json = (statusCode, obj) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) });

async function underRateLimit(event) {
  const ip = String((event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['x-forwarded-for'])) || 'unknown')
    .split(',')[0].trim().replace(/[^0-9a-fA-F:.]/g, '').slice(0, 45) || 'unknown';
  const key = 'rl-lead-' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24) + '-' + new Date().toISOString().slice(0, 13);
  try {
    return await withStore(event, async (s) => {
      const rec = (await s.get(key, { type: 'json' })) || { n: 0 };
      if (rec.n >= MAX_PER_HOUR) return false;
      await s.setJSON(key, { n: rec.n + 1 });
      return true;
    });
  } catch (e) {
    console.warn('lead rate limit store unavailable, allowing:', e && e.message);
    return true;
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (String((event.body || '').length) > 6000) return json(413, { error: 'Request too large' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Invalid request' }); }
  if (!b || typeof b !== 'object') return json(400, { error: 'Invalid request' });

  // Honeypot: real people never see this field. Pretend success so bots learn nothing.
  if (clean(b.website, 200)) return json(200, { ok: true });

  const type = TYPES.includes(b.type) ? b.type : null;
  if (!type) return json(400, { error: 'Choose how you want to use TAPSAG.' });

  const name = clean(b.name, 80);
  const email = clean(b.email, 254);
  const org = clean(b.org, 120);
  const message = clean(b.message, 500);
  const phoneRaw = clean(b.phone, 30);
  const SRCS = ['direct', 'instagram', 'tiktok', 'youtube', 'facebook', 'x', 'linkedin', 'gift', 'start', 'other'];
  const src = SRCS.includes(b.src) ? b.src : 'other';

  if (!name) return json(400, { error: 'Please enter your name.' });
  if (!EMAIL_RE.test(email)) return json(400, { error: 'Check your email address.' });
  if (type === 'church' && !org) return json(400, { error: 'Please enter your church or organization.' });
  let phone = '';
  if (phoneRaw) {
    phone = normalizePhone(phoneRaw);
    if (!phone) return json(400, { error: 'Enter a 10-digit US or Canada phone number, or leave it blank.' });
  }
  if (b.consent !== true) return json(400, { error: 'Please tick the box so we may contact you.' });

  if (!(await underRateLimit(event))) return json(429, { error: 'Too many tries. Please wait a little and try again.' });

  const now = new Date().toISOString();
  let lead, duplicate = false;
  try {
    await withStore(event, async (s) => {
      const mk = emailKey(type, email);
      const existingId = await s.get(mk, { type: 'json' });
      if (existingId && existingId.id) {
        const prev = await s.get('lead-' + existingId.id, { type: 'json' });
        if (prev) {
          duplicate = true;
          prev.submissions = (prev.submissions || 1) + 1;
          prev.updated = now;
          // Keep the freshest details the person gave us.
          prev.name = name; if (org) prev.org = org; if (phone) prev.phone = phone; if (message) prev.message = message;
          await s.setJSON('lead-' + prev.id, prev);
          lead = prev;
          return;
        }
      }
      const id = 'l_' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
      lead = { id, type, name, email, phone, org, message, src, status: 'new', submissions: 1,
               consent_at: now, created: now, updated: now, notes: [], notify: 'pending' };
      await s.setJSON('lead-' + id, lead);
      await s.setJSON(mk, { id });
    });
  } catch (e) {
    console.error('save-lead storage error:', e && e.message);
    return json(500, { error: 'Could not save right now. Please try again in a moment.' });
  }

  // Notify the owner and confirm to the lead. A repeat submission does not re-send emails.
  if (!duplicate) {
    let notify = 'sent';
    try {
      await sendResend({
        to: process.env.LEAD_NOTIFY_TO || process.env.REPLY_TO || 'tapsag1940@gmail.com',
        subject: `New TAPSAG ${type === 'church' ? 'church' : 'gift-sender'} lead: ${lead.name}`,
        html: ownerEmail(lead), replyTo: lead.email,
      });
    } catch (e) { notify = 'owner-email-failed'; console.error('lead owner email failed:', e && e.message); }
    try {
      await sendResend({
        to: lead.email,
        subject: type === 'church' ? 'We received your TAPSAG for Churches interest' : 'Your first TAPSAG gift is ready when you are',
        html: leadConfirmEmail(lead),
      });
    } catch (e) { notify += '+confirm-failed'; console.error('lead confirm email failed:', e && e.message); }
    try {
      await withStore(event, async (s) => { lead.notify = notify; await s.setJSON('lead-' + lead.id, lead); });
    } catch (_) {}
  }
  return json(200, { ok: true });
};
