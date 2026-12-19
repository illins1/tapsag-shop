// create-checkout-session.js
// Creates a Stripe Checkout Session for the $1.99 paid SMS-delivery path.
// Calls Stripe's REST API directly (no stripe npm package needed).

const crypto = require('crypto');
const { isLibraryVerse, NOT_IN_LIBRARY } = require('./_verse-check');
const CONSENT_VERSION = '2026-12-v1';
const { smsReady, normalizePhone, isOwner } = require('./_sms');
const { withStore } = require('./_store');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  // Closed until Twilio + Stripe are fully set up and SMS_ENABLED=true. See _sms.js.
  // Owner requests are ALWAYS Stripe test mode: separate test key, never a real charge.
  const ownerTest = isOwner(event);
  if (!ownerTest && !smsReady()) {
    return { statusCode: 503, body: JSON.stringify({ error: 'Text delivery is coming soon.' }) };
  }

  const secretKey = ownerTest ? process.env.STRIPE_TEST_SECRET_KEY : process.env.STRIPE_SECRET_KEY;
  if (ownerTest && !String(secretKey || '').startsWith('sk_test_')) {
    return { statusCode: 503, body: JSON.stringify({ error: 'Owner test needs STRIPE_TEST_SECRET_KEY (a test-mode key).' }) };
  }
  if (!secretKey) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Server not configured: missing STRIPE_SECRET_KEY' }) };
  }

  let data;
  try {
    data = JSON.parse(event.body);
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON body' }) };
  }

  const { sender_name, recipient_name, recipient_contact, gift_id } = data || {};
  if (!sender_name || !recipient_name || !recipient_contact) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing required fields' }) };
  }
  if (data.sms_consent !== true) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Please confirm you have permission to text this person.' }) };
  }
  const phone = normalizePhone(recipient_contact);
  if (!phone) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Enter a 10-digit US or Canada phone number' }) };
  }
  // Optional: refuse landlines before anyone pays. Off unless SMS_LOOKUP=true, because Twilio
  // charges a small fee for line-type lookups. If the lookup itself fails, we let checkout continue.
  if (process.env.SMS_LOOKUP === 'true') {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID, tok = process.env.TWILIO_AUTH_TOKEN;
      const lr = await fetch(`https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(phone)}?Fields=line_type_intelligence`, {
        headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64') },
      });
      if (lr.ok) {
        const info = await lr.json();
        const type = info.line_type_intelligence && info.line_type_intelligence.type;
        if (info.valid === false || type === 'landline') {
          return { statusCode: 422, body: JSON.stringify({ error: 'That number cannot receive texts. Use a mobile number, or send this gift free by email.' }) };
        }
      }
    } catch (e) {
      console.warn('phone lookup skipped:', e && e.message);
    }
  }
  if (!/^g_[A-Za-z0-9]{1,38}$/.test(String(gift_id || ''))) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing gift_id — save the gift media first via /save-gift' }) };
  }

  // The text is built only from the saved (already moderated) gift, never from the request.
  let gift;
  try {
    gift = await withStore(event, (store) => store.get(gift_id, { type: 'json' }));
  } catch (e) {
    console.error('checkout gift lookup error:', e && e.message);
    return { statusCode: 500, body: JSON.stringify({ error: 'Could not start checkout. Please try again.' }) };
  }
  if (!gift) return { statusCode: 404, body: JSON.stringify({ error: 'Gift not found' }) };

  if (!isLibraryVerse(gift.verse_ref, gift.verse_text)) {
    return { statusCode: 422, body: JSON.stringify({ error: NOT_IN_LIBRARY }) };
  }

  // Consent evidence: when, which gift, which wording. The number is stored only as a hash.
  try {
    await withStore(event, (store) => store.setJSON('consent-' + gift_id, {
      at: new Date().toISOString(), wording: CONSENT_VERSION, test: ownerTest,
      phone_sha256: crypto.createHash('sha256').update(phone).digest('hex'),
    }));
  } catch (e) {
    console.error('consent record error:', e && e.message);
    return { statusCode: 500, body: JSON.stringify({ error: 'Could not start checkout. Please try again.' }) };
  }

  const siteUrl = process.env.URL || 'https://tapsag.shop';

  const params = new URLSearchParams();
  params.append('mode', 'payment');
  params.append('success_url', `${siteUrl}/success.html?gift_id=${encodeURIComponent(gift_id)}&session_id={CHECKOUT_SESSION_ID}`);
  params.append('cancel_url', `${siteUrl}/`);
  params.append('line_items[0][price_data][currency]', 'usd');
  params.append('line_items[0][price_data][product_data][name]', 'Tapsag — Text Delivery');
  params.append('line_items[0][price_data][unit_amount]', '199');
  params.append('line_items[0][quantity]', '1');
  params.append('metadata[recipient_contact]', phone);
  params.append('metadata[gift_id]', gift_id);
  if (ownerTest) params.append('metadata[owner_test]', '1');

  try {
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(secretKey + ':').toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });

    const session = await res.json();
    if (!res.ok) {
      console.error('Stripe session creation failed:', session);
      return { statusCode: 502, body: JSON.stringify({ error: session.error?.message || 'Stripe error' }) };
    }

    return { statusCode: 200, body: JSON.stringify({ url: session.url }) };
  } catch (err) {
    console.error('create-checkout-session error:', err);
    return { statusCode: 500, body: JSON.stringify({ error: 'Failed to create checkout session' }) };
  }
};
