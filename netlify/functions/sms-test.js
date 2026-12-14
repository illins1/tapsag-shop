// Owner-only Twilio test. Sends one fixed message to SMS_TEST_NUMBER and nowhere else.
// Works while public SMS stays locked. No payment involved. The number never comes from the request.
const { isOwner, normalizePhone } = require('./_sms');

const out = (statusCode, data) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(data),
});

exports.handler = async (event) => {
  if (!isOwner(event)) return out(401, { error: 'Not allowed' });
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_PHONE_NUMBER: from, SMS_TEST_NUMBER } = process.env;
  const to = normalizePhone(SMS_TEST_NUMBER);
  const missing = Object.entries({ TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_PHONE_NUMBER: from, SMS_TEST_NUMBER: to })
    .filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) return out(503, { error: 'Missing settings', missing });

  const base = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages`;
  const headers = { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64') };
  let r;
  if (event.httpMethod === 'POST') {
    r = await fetch(base + '.json', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: from, Body: 'TAPSAG: private delivery test. Msg&data rates may apply. Reply STOP to opt out, HELP for help.' }).toString(),
    });
  } else {
    const id = String((event.queryStringParameters || {}).sid || '');
    if (!/^SM[0-9a-f]{32}$/i.test(id)) return out(400, { error: 'Bad sid' });
    r = await fetch(`${base}/${id}.json`, { headers });
  }
  const m = await r.json().catch(() => ({}));
  if (!r.ok) return out(502, { error: m.message || 'Twilio error', code: m.code || null });
  return out(200, { sid: m.sid, status: m.status, errorCode: m.error_code || null });
};
