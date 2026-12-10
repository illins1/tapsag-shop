// Run: node --test test/        (no network, no paid services; store and email are mocked)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fn = (n) => path.join(__dirname, '../netlify/functions', n);

// ---- mocks: in-memory blob store + controllable email sender
const mem = new Map();
let emailMode = 'ok', emailCalls = 0;
require.cache[require.resolve(fn('_store.js'))] = { id: 'x', filename: 'x', loaded: true, exports: {
  withStore: async (_e, f) => f({ get: async (k) => (mem.has(k) ? JSON.parse(mem.get(k)) : null), setJSON: async (k, v) => { mem.set(k, JSON.stringify(v)); } }) } };
require.cache[require.resolve(fn('_omnisend-send.js'))] = { id: 'y', filename: 'y', loaded: true, exports: {
  sendVerseGift: async () => { emailCalls++; if (emailMode === 'fail') throw new Error('Resend down'); return { id: 'em_' + emailCalls }; } } };
delete process.env.OPENAI_API_KEY;

const save = require(fn('save-gift.js')).handler, send = require(fn('send-gift.js')).handler, get = require(fn('get-gift.js')).handler;

const jpeg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]).toString('base64');
const mp4 = 'data:video/mp4;base64,' + Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(4000, 3)]).toString('base64');
const base = { verse_text: 'The Lord is my shepherd', verse_ref: 'Psalm 23:1', sender_name: 'Eli', recipient_name: 'Sam', personal_note: 'Thinking of you' };
const post = (h, body, ip) => h({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': ip || '1.1.1.1' }, body: JSON.stringify(body) });
const MSG = 'Please add at least one photo or video before sending your gift.';

test('1 image-only gift saves and recipient can open it (15)', async () => {
  const r = await post(save, { ...base, mediaType: 'photo', mediaData: jpeg });
  assert.equal(r.statusCode, 200); const { giftId } = JSON.parse(r.body);
  const g = await get({ httpMethod: 'GET', queryStringParameters: { id: giftId } });
  assert.equal(g.statusCode, 200); assert.equal(JSON.parse(g.body).mediaType, 'photo');
});
test('2 video-only gift saves', async () => { assert.equal((await post(save, { ...base, mediaType: 'video', mediaData: mp4 })).statusCode, 200); });
test('3 image + video frames accepted', async () => { assert.equal((await post(save, { ...base, mediaType: 'video', mediaData: mp4, mediaFrames: [jpeg] })).statusCode, 200); });
test('4 text-only submission FAILS', async () => { const r = await post(save, base); assert.equal(r.statusCode, 400); assert.equal(JSON.parse(r.body).error, MSG); });
test('5 empty submission FAILS', async () => { const r = await post(save, {}); assert.equal(r.statusCode, 400); assert.equal(JSON.parse(r.body).error, MSG); });
test('6 missing attachment / empty data FAILS', async () => {
  for (const b of [{ mediaType: 'photo' }, { mediaType: 'photo', mediaData: '' }, { mediaData: jpeg }, { mediaType: 'photo', mediaData: 'data:image/jpeg;base64,' }])
    assert.equal((await post(save, { ...base, ...b })).statusCode, 400);
});
test('7 invalid/forged file FAILS (wrong bytes, wrong type, bad base64)', async () => {
  const fake = 'data:image/jpeg;base64,' + Buffer.from('<script>alert(1)</script>'.repeat(20)).toString('base64');
  assert.equal((await post(save, { ...base, mediaType: 'photo', mediaData: fake })).statusCode, 415);
  assert.equal((await post(save, { ...base, mediaType: 'photo', mediaData: mp4 })).statusCode, 415);
  assert.equal((await post(save, { ...base, mediaType: 'photo', mediaData: 'data:image/png;base64,@@@@' })).statusCode, 400);
});
test('8 oversized file FAILS', async () => { assert.equal((await post(save, { ...base, mediaType: 'video', mediaData: 'data:video/mp4;base64,' + 'A'.repeat(6_100_000) })).statusCode, 413); });
test('9/10 interrupted (truncated) upload FAILS and creates nothing', async () => {
  const before = mem.size;
  const r = await post(save, { ...base, mediaType: 'photo', mediaData: jpeg.slice(0, 60) + '=' });
  assert.ok(r.statusCode >= 400); assert.equal(mem.size, before);
});
test('11 double-click / 12 retry with same key = ONE gift', async () => {
  const body = { ...base, mediaType: 'photo', mediaData: jpeg, idempotency_key: 'retrykey12345' }; const before = mem.size;
  const [a, b] = await Promise.all([post(save, body), post(save, body)]); const c = await post(save, body);
  const ids = new Set([a, b, c].map(x => JSON.parse(x.body).giftId));
  assert.equal(ids.size, 1); assert.ok(mem.size - before <= 1);
});
test('email without a saved gift FAILS (text-only email hole closed)', async () => {
  const n = emailCalls; const r = await post(send, { ...base, recipient_contact: 'a@b.com' }, '2.2.2.2');
  assert.equal(r.statusCode, 400); assert.equal(JSON.parse(r.body).error, MSG); assert.equal(emailCalls, n);
});
test('email pointing at a media-less record FAILS', async () => {
  mem.set('g_bad', JSON.stringify({ giftId: 'g_bad', verse_text: 'x' })); const n = emailCalls;
  assert.equal((await post(send, { ...base, gift_id: 'g_bad', recipient_contact: 'a@b.com' }, '2.2.2.3')).statusCode, 400); assert.equal(emailCalls, n);
});
test('13 email failure keeps the gift; retry then succeeds; no duplicate email', async () => {
  const { giftId } = JSON.parse((await post(save, { ...base, mediaType: 'photo', mediaData: jpeg })).body);
  emailMode = 'fail'; const f = await post(send, { ...base, gift_id: giftId, recipient_contact: 'r@x.com' }, '3.3.3.3');
  assert.equal(f.statusCode, 500);
  assert.equal((await get({ httpMethod: 'GET', queryStringParameters: { id: giftId } })).statusCode, 200); // gift survives
  assert.equal(JSON.parse(mem.get(giftId)).sends || 0, 0);                                                   // quota not burned
  emailMode = 'ok'; const n = emailCalls;
  assert.equal((await post(send, { ...base, gift_id: giftId, recipient_contact: 'r@x.com' }, '3.3.3.3')).statusCode, 200);
  const dup = await post(send, { ...base, gift_id: giftId, recipient_contact: 'r@x.com' }, '3.3.3.3');
  assert.equal(JSON.parse(dup.body).duplicate, true); assert.equal(emailCalls, n + 1);
});
test('14 simultaneous submissions (200 concurrent) all succeed, timed', async () => {
  const N = 200, t = Date.now();
  const rs = await Promise.all(Array.from({ length: N }, (_, i) => post(save, { ...base, mediaType: i % 2 ? 'video' : 'photo', mediaData: i % 2 ? mp4 : jpeg, idempotency_key: 'load-key-' + i }, '9.9.' + i + '.1')));
  const ok = rs.filter(r => r.statusCode === 200).length; const ms = Date.now() - t;
  console.log(`# load: ${ok}/${N} ok in ${ms}ms (in-process, mocked store — measures handler logic only)`);
  assert.equal(ok, N);
});
