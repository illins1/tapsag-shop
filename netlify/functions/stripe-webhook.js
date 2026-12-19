// stripe-webhook.js
// Verifies the Stripe webhook signature manually (HMAC-SHA256, no SDK needed)
// and, on successful payment, texts the gift link through Twilio.

const crypto = require('crypto');
const { sendVerseGift } = require('./_omnisend-send');
const { withStore } = require('./_store');

function verifyStripeSignature(payload, sigHeader, secret) {
  const parts = Object.fromEntries(
    sigHeader.split(',').map(kv => {
      const [k, v] = kv.split('=');
      return [k, v];
    })
  );
  const age = Math.abs(Date.now() / 1000 - Number(parts.t));
  if (!Number.isFinite(age) || age > 300) return false; // stale or malformed timestamp: replay protection
  const signedPayload = `${parts.t}.${payload}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1 || ''));
}


// Never keep money for a text that could not be sent.
async function refundPayment(session) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!session.payment_intent || !key) throw new Error('cannot refund: missing payment_intent or STRIPE_SECRET_KEY');
  const res = await fetch('https://api.stripe.com/v1/refunds', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': 'tapsag-refund-' + session.id,
    },
    body: new URLSearchParams({ payment_intent: session.payment_intent, reason: 'requested_by_customer', 'metadata[why]': 'sms_not_delivered' }).toString(),
  });
  if (res.ok) return;
  const b = await res.json().catch(() => ({}));
  if (b.error && b.error.code === 'charge_already_refunded') return;
  throw new Error('refund failed: ' + ((b.error && b.error.message) || res.status));
}

// One quick retry for a transient Twilio hiccup before we give up and refund.
async function sendWithRetry(args) {
  try { return await sendVerseGift(args); }
  catch (e) { await new Promise((r) => setTimeout(r, 1500)); return await sendVerseGift(args); }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const sigHeader = event.headers['stripe-signature'];

  if (!webhookSecret || !sigHeader) {
    return { statusCode: 400, body: 'Missing webhook secret or signature header' };
  }

  const rawBody = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;

  const matches = (secret) => {
    try { return !!secret && verifyStripeSignature(rawBody, sigHeader, secret); } catch (e) { return false; }
  };
  const fromTestEndpoint = matches(process.env.STRIPE_TEST_WEBHOOK_SECRET);
  if (!fromTestEndpoint && !matches(webhookSecret)) {
    return { statusCode: 400, body: 'Invalid signature' };
  }

  const stripeEvent = JSON.parse(rawBody);

  const session = (stripeEvent.data && stripeEvent.data.object) || {};
  const paidEvent = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(stripeEvent.type);
  const meta = session.metadata || {};

  if (paidEvent && session.payment_status === 'paid' && meta.gift_id) {
    const key = 'sms-' + meta.gift_id;
    const sessionKey = 'paid-' + String(session.id || '').replace(/[^A-Za-z0-9_]/g, '');
    // Test-mode payments prove checkout + webhook only. They never send a text.
    if (fromTestEndpoint || session.livemode === false || meta.owner_test === '1') {
      console.log('TEST payment verified, no text sent:', session.id);
      return { statusCode: 200, body: JSON.stringify({ received: true, test: true }) };
    }
    try {
      // Stripe can deliver the same event twice: never text twice for one payment.
      const done = await withStore(event, (s) => s.get(sessionKey, { type: 'json' }));
      if (done) return { statusCode: 200, body: JSON.stringify({ received: true, duplicate: true }) };

      const gift = await withStore(event, (s) => s.get(meta.gift_id, { type: 'json' }));
      if (!gift) throw new Error('Paid gift not found: ' + meta.gift_id);

      const result = await sendWithRetry({
        sender_name: gift.sender_name || 'A friend',
        recipient_name: gift.recipient_name || 'Friend',
        recipient_contact: meta.recipient_contact,
        personal_note: gift.personal_note,
        verse_text: gift.verse_text,
        verse_ref: gift.verse_ref,
        gift_id: meta.gift_id
      });
      await withStore(event, async (s) => {
        await s.setJSON(sessionKey, { at: new Date().toISOString() });
        await s.setJSON(key, { sid: result.sid, at: new Date().toISOString() });
      });
    } catch (err) {
      console.error('PAID TEXT NOT SENT, refunding:', session.id, err && err.message);
      try {
        await withStore(event, (s) => s.setJSON(key, { sid: null, at: new Date().toISOString() }));
      } catch (_) {}
      try {
        await refundPayment(session);
        await withStore(event, (s) => s.setJSON(sessionKey, { refunded: true, at: new Date().toISOString() }));
        return { statusCode: 200, body: JSON.stringify({ received: true, refunded: true }) };
      } catch (refundErr) {
        console.error('REFUND FAILED (refund by hand in Stripe):', session.id, refundErr && refundErr.message);
        // Non-200 makes Stripe retry and shows the failure in the Stripe dashboard.
        return { statusCode: 500, body: 'Text not sent, refund failed' };
      }
    }
  }

  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};
