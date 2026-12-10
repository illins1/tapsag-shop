// Blobs requires no separate account/API key — it's built into the
// Netlify site itself and works automatically once @netlify/blobs is a
// dependency (see package.json) and the site is deployed on Netlify.

const { withStore } = require('./_store');
const { moderate } = require('./_moderate');
const { validateMedia, MEDIA_REQUIRED_MSG } = require('./_media');
const crypto = require('crypto');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  let payload;
  try {
    payload = JSON.parse(event.body);
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body' }) };
  }

  const { mediaType, mediaData, mediaFrames, verse_text, verse_ref, sender_name, recipient_name, personal_note, idempotency_key } = payload;

  // PERMANENT RULE: no photo/video, no gift. Checked on the server, never trust the browser.
  const media = validateMedia(mediaType, mediaData);
  if (!media.ok) {
    return { statusCode: media.status, body: JSON.stringify({ error: media.error }) };
  }
  if (!verse_text || typeof verse_text !== 'string') {
    return { statusCode: 400, body: JSON.stringify({ error: 'Please choose a verse before sending your gift.' }) };
  }

  // Retries with the same idempotency key return the same gift instead of creating a duplicate.
  const idem = typeof idempotency_key === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(idempotency_key) ? idempotency_key : null;
  const fixedId = idem ? 'g_' + crypto.createHash('sha256').update(idem).digest('hex').slice(0, 20) : null;
  if (fixedId) {
    try {
      const existing = await withStore(event, (store) => store.get(fixedId, { type: 'json' }));
      if (existing && existing.mediaData) {
        return { statusCode: 200, body: JSON.stringify({ giftId: fixedId, duplicate: true }) };
      }
    } catch (e) {
      console.warn('save-gift idempotency lookup failed, continuing:', e && e.message);
    }
  }

  // Content safety: note + names as text, photo itself or 3 video stills as images.
  const images = mediaType === 'video'
    ? (Array.isArray(mediaFrames) ? mediaFrames.filter(f => typeof f === 'string' && f.startsWith('data:image/')).slice(0, 3) : [])
    : (typeof mediaData === 'string' && mediaData.startsWith('data:image/') ? [mediaData] : []);
  const check = await moderate({ texts: [personal_note, sender_name, recipient_name], images });
  if (!check.ok) {
    return { statusCode: 422, body: JSON.stringify({ error: check.reason }) };
  }

  const giftId = fixedId || ('g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  const record = {
    giftId,
    mediaType,       // 'photo' | 'video'
    mediaData,       // base64 data URL
    verse_text,
    verse_ref: verse_ref || '',
    sender_name: sender_name || '',
    recipient_name: recipient_name || '',
    personal_note: personal_note || '',
    comments: [],
    createdAt: new Date().toISOString()
  };

  try {
    // Write, then read back: only report success if the media actually landed intact.
    const saved = await withStore(event, async (store) => {
      await store.setJSON(giftId, record);
      return store.get(giftId, { type: 'json' });
    });
    if (!saved || !saved.mediaData || saved.mediaData.length !== mediaData.length) {
      console.error('save-gift verify failed for', giftId);
      return { statusCode: 500, body: JSON.stringify({ error: 'Your gift didn’t finish saving. Nothing was sent — please try again.' }) };
    }
    console.log('save-gift ok', giftId, media.kind, media.bytes + 'B');
    return { statusCode: 200, body: JSON.stringify({ giftId }) };
  } catch (err) {
    console.error('save-gift error:', err && err.message, err && err.blobErrors);
    return { statusCode: 500, body: JSON.stringify({ error: 'Could not save gift media: ' + String((err && err.message) || 'server error').slice(0, 160) }) };
  }
};
