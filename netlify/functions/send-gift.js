// send-gift.js
// FREE delivery path — email only (sent through Resend by _omnisend-send.js).
// Text/SMS delivery is paid and goes through create-checkout-session.js ->
// Stripe -> stripe-webhook.js instead.
//
// Safety rules (so the open endpoint can't be used to spam or inject):
// - Valid email address only, with length limits on every field.
// - If a gift was saved first, the verse/note/sender come from the SAVED (already
//   moderated) gift, not from the request, and each gift can be emailed at most
//   MAX_SENDS_PER_GIFT times.
// - If no gift was saved, the text is moderated here before sending.
// - Per-visitor rate limit (MAX_PER_HOUR sends per IP per hour).

const { sendVerseGift } = require('./_omnisend-send');
const { withStore } = require('./_store');
const { moderate } = require('./_moderate');
const { validateMedia, MEDIA_REQUIRED_MSG } = require('./_media');
const crypto = require('crypto');
const DUP_WINDOW_MS = 10 * 60 * 1000; // same gift to same address inside this window = retry, not a new email

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const GIFT_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_SENDS_PER_GIFT = 20;
const MAX_PER_HOUR = 40;

const cap = (v, n) => String(v == null ? '' : v).slice(0, n);
const fail = (statusCode, error) => ({ statusCode, body: JSON.stringify({ error }) });

async function underRateLimit(event) {
  const ip = String(
    (event.headers && (event.headers['x-nf-client-connection-ip'] || event.headers['x-forwarded-for'])) || 'unknown'
  ).split(',')[0].trim().replace(/[^0-9a-fA-F:.]/g, '').slice(0, 45) || 'unknown';
  const key = 'rl-' + ip + '-' + new Date().toISOString().slice(0, 13); // per hour
  try {
    return await withStore(event, async (store) => {
      const rec = (await store.get(key, { type: 'json' })) || { n: 0 };
      if (rec.n >= MAX_PER_HOUR) return false;
      await store.setJSON(key, { n: rec.n + 1 });
      return true;
    });
  } catch (e) {
    console.warn('rate limit store unavailable, allowing:', e && e.message);
    return true; // never block real gifts because of a storage hiccup
  }
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return fail(405, 'Method not allowed');

  let payload;
  try {
    payload = JSON.parse(event.body);
  } catch (e) {
    return fail(400, 'Invalid request body');
  }
  if (!payload || typeof payload !== 'object') return fail(400, 'Invalid request body');

  const to = String(payload.recipient_contact || '').trim();
  if (!to.includes('@')) {
    return fail(400, 'Text delivery requires payment — use the paid checkout flow instead.');
  }
  if (to.length > 254 || !EMAIL_RE.test(to)) return fail(400, 'Check the email address');

  if (!(await underRateLimit(event))) {
    return fail(429, 'Too many gifts sent right now. Please try again later.');
  }

  let gift = {
    sender_name: cap(payload.sender_name, 60),
    recipient_name: cap(payload.recipient_name, 60),
    personal_note: cap(payload.personal_note, 500),
    verse_text: cap(payload.verse_text, 1500),
    verse_ref: cap(payload.verse_ref, 80),
    gift_id: null,
  };

  // PERMANENT RULE: an email can only carry a gift that was already saved WITH media.
  // No gift_id, or a saved gift without valid media, is rejected before anything is sent.
  const giftId = payload.gift_id ? String(payload.gift_id) : '';
  if (!giftId) return fail(400, MEDIA_REQUIRED_MSG);
  if (!GIFT_ID_RE.test(giftId)) return fail(400, 'Invalid gift');

  let rec;
  try {
    rec = await withStore(event, (store) => store.get(giftId, { type: 'json' }));
  } catch (err) {
    console.error('send-gift lookup error:', err);
    return fail(500, 'Could not send right now. Please try again.');
  }
  if (!rec) return fail(404, 'Gift not found');
  const media = validateMedia(rec.mediaType, rec.mediaData);
  if (!media.ok) return fail(400, MEDIA_REQUIRED_MSG);
  if ((rec.sends || 0) >= MAX_SENDS_PER_GIFT) return fail(429, 'This gift has reached its send limit');

  // Retry safety: same gift to the same address moments ago -> report success, send nothing new.
  const toKey = crypto.createHash('sha256').update(to.toLowerCase()).digest('hex').slice(0, 16);
  const lastSent = rec.sentTo && rec.sentTo[toKey];
  if (lastSent && Date.now() - lastSent < DUP_WINDOW_MS) {
    return { statusCode: 200, body: JSON.stringify({ success: true, duplicate: true }) };
  }

  gift.sender_name = cap(rec.sender_name, 60) || gift.sender_name;
  gift.personal_note = cap(rec.personal_note, 500);
  gift.verse_text = cap(rec.verse_text, 1500) || gift.verse_text;
  gift.verse_ref = cap(rec.verse_ref, 80);
  // Only the saved (moderated) recipient name or the generic "Friend" is allowed.
  if (gift.recipient_name !== 'Friend') gift.recipient_name = cap(rec.recipient_name, 60) || 'Friend';
  gift.gift_id = giftId;

  try {
    const result = await sendVerseGift({ ...gift, recipient_contact: to });
    // Record the send only AFTER the email succeeded. A failed email never burns the quota,
    // and the saved gift is left untouched so the sender can simply retry.
    try {
      await withStore(event, async (store) => {
        const fresh = (await store.get(giftId, { type: 'json' })) || rec;
        fresh.sends = (fresh.sends || 0) + 1;
        fresh.sentTo = Object.assign({}, fresh.sentTo, { [toKey]: Date.now() });
        await store.setJSON(giftId, fresh);
      });
    } catch (e) {
      console.warn('send-gift: email sent but bookkeeping failed:', e && e.message);
    }
    return { statusCode: 200, body: JSON.stringify({ success: true, ...result }) };
  } catch (err) {
    console.error('send-gift email failure (gift ' + giftId + ' is saved and still viewable):', err && err.message);
    const status = /missing RESEND_API_KEY|Missing required fields/.test(err.message) ? 400 : 500;
    return fail(status, err.message);
  }
};
