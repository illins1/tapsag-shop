// Single source of truth for "can we really send a paid text right now?"
// The SMS tab on the site and the $1.99 checkout both use this, so nobody can
// be charged for a text that has no way to be sent.
const crypto = require('crypto');
const REQUIRED = [
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
];

const missingSettings = () => REQUIRED.filter((k) => !process.env[k]);
// SMS_ENABLED=true is the owner's go switch: set it only after Twilio approves the number.
const smsReady = () => process.env.SMS_ENABLED === 'true' && missingSettings().length === 0;

// Owner-only Stripe test while texting stays locked for everyone else.
// Needs the OWNER_KEY in a request header; public visitors are unaffected.
function isOwner(event) {
  const real = process.env.OWNER_KEY || '';
  const given = (event.headers && event.headers['x-owner-key']) || '';
  if (!real || !given) return false;
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  return crypto.timingSafeEqual(h(given), h(real));
}

// US/Canada numbers only. Returns +1XXXXXXXXXX or null.
function normalizePhone(raw) {
  const s = String(raw || '').trim();
  if (!/^\+?[\d\s().-]+$/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? '+1' + d : null;
}

module.exports = { smsReady, missingSettings, normalizePhone, isOwner };
