// Offline tests for the /start funnel, owner leads API and Stripe webhook hardening.
// Netlify Blobs and Resend are replaced with in-memory fakes. No network, no keys.
const assert = require('assert');
const crypto = require('crypto');
const Module = require('module');
const path = require('path');

const mem = new Map();
const fakeStore = {
  get: async (k) => (mem.has(k) ? JSON.parse(mem.get(k)) : null),
  setJSON: async (k, v) => { mem.set(k, JSON.stringify(v)); },
  delete: async (k) => { mem.delete(k); },
  list: async ({ prefix }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
};
const origLoad = Module._load;
Module._load = function (req, parent, ...r) {
  if (/_store(\.js)?$/.test(req)) return { withStore: async (_e, fn) => fn(fakeStore) };
  return origLoad.call(this, req, parent, ...r);
};

const emails = [];
const refunds = [];
global.fetch = async (url, opts) => {
  if (String(url).startsWith('https://api.resend.com/emails')) {
    const body = JSON.parse(opts.body);
    if (process.env.FAIL_RESEND) return { ok: false, status: 500, text: async () => 'boom' };
    emails.push(body); return { ok: true, status: 200, json: async () => ({ id: 'x' }), text: async () => '' };
  }
  if (String(url).startsWith('https://api.twilio.com/')) return { ok: false, status: 400, text: async () => 'twilio down' };
  if (String(url).startsWith('https://api.stripe.com/v1/refunds')) { refunds.push(opts); return { ok: true, status: 200, json: async () => ({ id: 're_1' }) }; }
  throw new Error('unexpected network call: ' + url);
};

process.env.RESEND_API_KEY = 're_test'; process.env.RESEND_FROM = 'TAPSAG <hello@tapsag.shop>';
process.env.OWNER_KEY = 'owner-secret-test-key-1234567890';

const fn = (n) => require(path.join('..', 'netlify', 'functions', n));
const save = fn('save-lead.js').handler, get = fn('get-leads.js').handler, hook = fn('stripe-webhook.js').handler;
const post = (b, ip = '1.1.1.1') => save({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': ip }, body: JSON.stringify(b) });
const owner = { 'x-owner-key': process.env.OWNER_KEY };
const good = { type: 'church', name: 'Pastor Sam', org: 'Grace Church', email: 'sam@grace.org', phone: '(303) 555-0142', message: 'Hi', consent: true, src: 'instagram' };

let n = 0; const t = async (name, f) => { try { await f(); n++; console.log('PASS', name); } catch (e) { console.log('FAIL', name, '\n', e.message); process.exitCode = 1; } };

(async () => {
  await t('rejects non-POST', async () => assert.equal((await save({ httpMethod: 'GET', headers: {} })).statusCode, 405));
  await t('rejects bad JSON', async () => assert.equal((await save({ httpMethod: 'POST', headers: {}, body: '{' })).statusCode, 400));
  await t('requires a valid type', async () => assert.equal((await post({ ...good, type: 'x' })).statusCode, 400));
  await t('requires name', async () => assert.equal((await post({ ...good, name: ' ' })).statusCode, 400));
  await t('rejects bad email', async () => assert.equal((await post({ ...good, email: 'nope@x' })).statusCode, 400));
  await t('church needs organization', async () => assert.equal((await post({ ...good, org: '' })).statusCode, 400));
  await t('rejects bad phone', async () => assert.equal((await post({ ...good, phone: '12' })).statusCode, 400));
  await t('requires consent', async () => assert.equal((await post({ ...good, consent: false })).statusCode, 400));
  await t('honeypot: fake success, nothing stored or sent', async () => {
    const r = await post({ ...good, website: 'http://spam' }); assert.equal(r.statusCode, 200);
    assert.equal(mem.size, 0); assert.equal(emails.length, 0);
  });
  await t('saves a church lead, emails owner and lead', async () => {
    const r = await post(good); assert.equal(r.statusCode, 200);
    const keys = [...mem.keys()].filter((k) => /^lead-l_/.test(k)); assert.equal(keys.length, 1);
    const lead = JSON.parse(mem.get(keys[0]));
    assert.equal(lead.status, 'new'); assert.equal(lead.type, 'church'); assert.equal(lead.phone, '+13035550142');
    assert(!JSON.stringify(lead).includes('1.1.1.1'), 'IP must not be stored');
    assert.equal(emails.length, 2); assert.equal(emails[0].to[0], 'tapsag1940@gmail.com'); assert.equal(emails[1].to[0], 'sam@grace.org');
    assert.equal(emails[0].reply_to, 'sam@grace.org'); assert.equal(lead.notify, 'sent');
  });
  await t('duplicate email merges, no repeat emails', async () => {
    emails.length = 0; const r = await post({ ...good, name: 'Pastor Samuel' }); assert.equal(r.statusCode, 200);
    assert.equal([...mem.keys()].filter((k) => /^lead-l_/.test(k)).length, 1);
    const lead = JSON.parse(mem.get([...mem.keys()].find((k) => /^lead-l_/.test(k))));
    assert.equal(lead.submissions, 2); assert.equal(lead.name, 'Pastor Samuel'); assert.equal(emails.length, 0);
  });
  await t('same email as a gift sender is a separate lead', async () => {
    const r = await post({ type: 'sender', name: 'Sam', email: 'sam@grace.org', consent: true }); assert.equal(r.statusCode, 200);
    assert.equal([...mem.keys()].filter((k) => /^lead-l_/.test(k)).length, 2);
  });
  await t('HTML in fields is escaped in emails', async () => {
    emails.length = 0;
    await post({ type: 'sender', name: '<script>alert(1)</script>', email: 'xss@test.com', consent: true });
    assert(!emails[0].html.includes('<script>')); assert(emails[0].html.includes('&lt;script&gt;'));
  });
  await t('lead is kept even if Resend fails', async () => {
    process.env.FAIL_RESEND = '1';
    const r = await post({ type: 'sender', name: 'Ann', email: 'ann@test.com', consent: true }); assert.equal(r.statusCode, 200);
    const lead = [...mem.values()].map((v) => JSON.parse(v)).find((l) => l.email === 'ann@test.com');
    assert(lead && /failed/.test(lead.notify)); delete process.env.FAIL_RESEND;
  });
  await t('rate limit: 7th try in an hour is refused', async () => {
    let last; for (let i = 0; i < 7; i++) last = await post({ ...good, email: `r${i}@test.com` }, '9.9.9.9');
    assert.equal(last.statusCode, 429);
  });
  await t('get-leads: no key or wrong key is refused', async () => {
    assert.equal((await get({ httpMethod: 'GET', headers: {} })).statusCode, 401);
    assert.equal((await get({ httpMethod: 'GET', headers: { 'x-owner-key': 'wrong' } })).statusCode, 401);
  });
  let id;
  await t('get-leads: owner sees leads and counts', async () => {
    const r = await get({ httpMethod: 'GET', headers: owner }); assert.equal(r.statusCode, 200);
    const j = JSON.parse(r.body); assert(j.leads.length >= 3); assert(j.counts.church >= 1 && j.counts.sender >= 1); assert.equal(j.counts.new, j.counts.total);
    id = j.leads.find((l) => l.email === 'sam@grace.org' && l.type === 'church').id;
  });
  await t('owner updates status and adds a note', async () => {
    const r = await get({ httpMethod: 'POST', headers: owner, body: JSON.stringify({ id, status: 'contacted', note: 'Called, voicemail' }) });
    assert.equal(r.statusCode, 200);
    const lead = JSON.parse(mem.get('lead-' + id)); assert.equal(lead.status, 'contacted'); assert.equal(lead.notes[0].text, 'Called, voicemail');
  });
  await t('invalid status or id is refused', async () => {
    assert.equal((await get({ httpMethod: 'POST', headers: owner, body: JSON.stringify({ id, status: 'bogus' }) })).statusCode, 400);
    assert.equal((await get({ httpMethod: 'POST', headers: owner, body: JSON.stringify({ id: '../x', status: 'new' }) })).statusCode, 400);
  });
  await t('CORS only for the Command Center origin', async () => {
    const ok = await get({ httpMethod: 'OPTIONS', headers: { origin: 'https://illins1.github.io' } });
    assert.equal(ok.headers['Access-Control-Allow-Origin'], 'https://illins1.github.io');
    const no = await get({ httpMethod: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    assert(!no.headers['Access-Control-Allow-Origin']);
  });
  await t('owner can delete a lead and sign-up works again', async () => {
    assert.equal((await get({ httpMethod: 'POST', headers: owner, body: JSON.stringify({ id, action: 'delete' }) })).statusCode, 200);
    assert(!mem.has('lead-' + id));
    assert.equal((await post({ ...good, email: 'sam@grace.org' }, '7.7.7.7')).statusCode, 200);
  });

  // Stripe webhook signature hardening
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const sign = (body, ts) => `t=${ts},v1=` + crypto.createHmac('sha256', 'whsec_test').update(`${ts}.${body}`).digest('hex');
  const evt = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', payment_status: 'paid', livemode: false, metadata: { gift_id: 'g_abc' } } } });
  const now = Math.floor(Date.now() / 1000);
  await t('webhook: valid fresh test-mode signature accepted, no text sent', async () => {
    const r = await hook({ httpMethod: 'POST', headers: { 'stripe-signature': sign(evt, now) }, body: evt });
    assert.equal(r.statusCode, 200); assert.equal(JSON.parse(r.body).test, true);
  });
  await t('webhook: tampered body rejected', async () => {
    const r = await hook({ httpMethod: 'POST', headers: { 'stripe-signature': sign(evt, now) }, body: evt + ' ' }); assert.equal(r.statusCode, 400);
  });
  await t('webhook: stale (replayed) signature rejected', async () => {
    const r = await hook({ httpMethod: 'POST', headers: { 'stripe-signature': sign(evt, now - 3600) }, body: evt }); assert.equal(r.statusCode, 400);
  });
  await t('webhook: missing signature rejected', async () => assert.equal((await hook({ httpMethod: 'POST', headers: {}, body: evt })).statusCode, 400));

  await t('webhook: live payment whose text fails is refunded, once', async () => {
    process.env.TWILIO_ACCOUNT_SID = 'ACtest'; process.env.TWILIO_AUTH_TOKEN = 'tok'; process.env.TWILIO_PHONE_NUMBER = '+15555550100'; process.env.STRIPE_SECRET_KEY = 'sk_live_x';
    mem.set('g_live1', JSON.stringify({ sender_name: 'A', recipient_name: 'B', verse_text: 'The Lord is my shepherd.', verse_ref: 'Psalm 23:1' }));
    const live = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_live_1', payment_intent: 'pi_1', payment_status: 'paid', livemode: true, metadata: { gift_id: 'g_live1', recipient_contact: '+13035550142' } } } });
    const r = await hook({ httpMethod: 'POST', headers: { 'stripe-signature': sign(live, now) }, body: live });
    assert.equal(r.statusCode, 200); assert.equal(JSON.parse(r.body).refunded, true); assert.equal(refunds.length, 1);
    const again = await hook({ httpMethod: 'POST', headers: { 'stripe-signature': sign(live, now) }, body: live });
    assert.equal(JSON.parse(again.body).duplicate, true); assert.equal(refunds.length, 1);
  });

  console.log(`\n${n} passed` + (process.exitCode ? ', SOME FAILED' : ', 0 failed'));
})();
