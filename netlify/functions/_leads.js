// _leads.js — shared helpers for the /start lead funnel (save-lead.js, get-leads.js).
// Leads live in the same private Netlify Blobs store as gifts, under "lead-" keys.
// No IP addresses are stored. Everything a visitor types is escaped before it goes in an email.
const crypto = require('crypto');

const TYPES = ['sender', 'church'];
const STATUSES = ['new', 'contacted', 'qualified', 'converted', 'closed'];
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const emailKey = (type, email) =>
  'leadmail-' + crypto.createHash('sha256').update(type + ':' + email.toLowerCase()).digest('hex').slice(0, 40);

async function sendResend({ to, subject, html, replyTo }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('missing RESEND_API_KEY');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'Tapsag <onboarding@resend.dev>',
      to: [to],
      reply_to: replyTo || process.env.REPLY_TO || 'tapsag1940@gmail.com',
      subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 120),
      html,
    }),
  });
  if (!res.ok) throw new Error('resend ' + res.status + ' ' + (await res.text()).slice(0, 160));
}

const wrap = (inner) => `
  <div style="background:#0C0B14;padding:28px 14px;font-family:Georgia,serif;">
    <div style="max-width:480px;margin:0 auto;background:#13111F;border:1px solid rgba(201,168,76,.25);border-radius:14px;padding:28px 22px;color:#EDE8DA;">
      ${inner}
      <p style="color:#6d6553;font-size:11px;text-align:center;margin:22px 0 0;">TAPSAG &middot; Take A Picture, Send A Gift</p>
    </div>
  </div>`;

function ownerEmail(lead) {
  const row = (k, v) => v ? `<tr><td style="color:#8A8070;padding:4px 10px 4px 0;font-size:13px;">${esc(k)}</td><td style="color:#EDE8DA;font-size:14px;">${esc(v)}</td></tr>` : '';
  return wrap(`
    <p style="color:#E4C76B;font-size:12px;text-transform:uppercase;letter-spacing:1.5px;margin:0 0 10px;">New ${lead.type === 'church' ? 'church' : 'gift-sender'} lead</p>
    <table style="border-collapse:collapse;">
      ${row('Name', lead.name)}${row('Church / org', lead.org)}${row('Email', lead.email)}${row('Phone', lead.phone)}${row('Message', lead.message)}${row('Source', lead.src)}
    </table>
    <p style="color:#8A8070;font-size:12px;margin:16px 0 0;">Open Command Center &rarr; TAPSAG Funnel to update its status. Reply to this email to answer the lead directly.</p>`);
}

function leadConfirmEmail(lead) {
  const first = esc(lead.name.split(' ')[0]);
  if (lead.type === 'church') {
    return wrap(`
      <p style="font-size:18px;margin:0 0 10px;">Thank you, ${first}.</p>
      <p style="color:#c9c4b6;font-size:14px;line-height:1.6;margin:0 0 12px;">We received your interest in TAPSAG for ${esc(lead.org)}. We will reach out personally. You can reply to this email any time.</p>
      <p style="color:#c9c4b6;font-size:14px;line-height:1.6;margin:0;">Meanwhile, TAPSAG is free to try: send someone a photo or video with Scripture and a note at tapsag.shop.</p>`);
  }
  return wrap(`
    <p style="font-size:18px;margin:0 0 10px;">Welcome, ${first}.</p>
    <p style="color:#c9c4b6;font-size:14px;line-height:1.6;margin:0 0 16px;">Your first TAPSAG gift is one tap away: take a picture or video, pick a verse, add a note, and send it free by email.</p>
    <p style="text-align:center;margin:0;"><a href="https://tapsag.shop/?src=start" style="display:inline-block;background:linear-gradient(135deg,#8A6E2A,#E4C76B);color:#08070F;font-weight:bold;font-size:14px;padding:12px 26px;border-radius:10px;text-decoration:none;">Send my first gift</a></p>
    <p style="color:#8A8070;font-size:12px;line-height:1.5;margin:16px 0 0;">You asked for this email at tapsag.shop/start. To stop hearing from us, reply &ldquo;unsubscribe&rdquo; and we will remove you.</p>`);
}

module.exports = { TYPES, STATUSES, EMAIL_RE, clean, esc, emailKey, sendResend, ownerEmail, leadConfirmEmail };
