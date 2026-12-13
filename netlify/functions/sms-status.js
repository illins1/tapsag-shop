// GET                  -> { enabled }            is paid texting open?
// GET ?gift_id=g_...   -> { enabled, delivery }  what really happened to that gift's text
// Never returns phone numbers or keys.
const { smsReady } = require('./_sms');
const { withStore } = require('./_store');

const reply = (body) => ({
  statusCode: 200,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Method Not Allowed' };
  const enabled = smsReady();
  const giftId = String((event.queryStringParameters || {}).gift_id || '');
  if (!/^g_[A-Za-z0-9]{1,38}$/.test(giftId)) return reply({ enabled });

  try {
    const rec = await withStore(event, (s) => s.get('sms-' + giftId, { type: 'json' }));
    if (!rec) return reply({ enabled, delivery: 'pending' });
    if (!rec.sid) return reply({ enabled, delivery: 'failed' });

    // Ask Twilio what the carrier did with it: queued / sent / delivered / undelivered / failed.
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages/${rec.sid}.json`, {
      headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64') },
    });
    if (!r.ok) return reply({ enabled, delivery: 'accepted' });
    const m = await r.json();
    return reply({ enabled, delivery: m.status || 'accepted', errorCode: m.error_code || null });
  } catch (e) {
    console.error('sms-status error:', e && e.message);
    return reply({ enabled, delivery: 'unknown' });
  }
};
