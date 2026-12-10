// set-theme.js
// Owner-only. OWNER_KEY remains server-side; Command Center supplies it in a request header.
const crypto = require('crypto');
const { withStore } = require('./_store');
const SLUG_RE = /^[a-z0-9-]{1,40}$/;
const MAX_BG_CHARS = 900000;
const ALLOWED_ORIGIN = 'https://illins1.github.io';
function headers(origin) {
  const h = { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'Vary':'Origin' };
  if (origin === ALLOWED_ORIGIN) {
    h['Access-Control-Allow-Origin']=ALLOWED_ORIGIN;
    h['Access-Control-Allow-Methods']='POST, OPTIONS';
    h['Access-Control-Allow-Headers']='Content-Type, X-Owner-Key';
    h['Access-Control-Max-Age']='600';
  }
  return h;
}
function reply(status,origin,data) { return {statusCode:status,headers:headers(origin),body:JSON.stringify(data)}; }
function keyOk(given) {
  const real = process.env.OWNER_KEY || '';
  if (!real || !given) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(real).digest();
  return crypto.timingSafeEqual(a,b);
}
exports.handler = async (event) => {
  const origin = event.headers && (event.headers.origin || event.headers.Origin);
  if (event.httpMethod === 'OPTIONS') return {statusCode:204,headers:headers(origin),body:''};
  if (event.httpMethod !== 'POST') return reply(405,origin,{error:'Method not allowed'});
  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch (_) { return reply(400,origin,{error:'Bad request'}); }
  const given = event.headers && (event.headers['x-owner-key'] || event.headers['X-Owner-Key']);
  if (!keyOk(given || body.key)) return reply(401,origin,{error:'Not allowed'});
  const slug = String(body.slug || 'default').toLowerCase();
  if (!SLUG_RE.test(slug)) return reply(400,origin,{error:'Bad slug'});
  try {
    if (body.clear) {
      await withStore(event, store => store.delete('theme-' + slug));
      return reply(200,origin,{ok:true,slug,bg:null});
    }
    const bg = String(body.bg || '');
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(bg)) return reply(400,origin,{error:'Image required'});
    if (bg.length > MAX_BG_CHARS) return reply(413,origin,{error:'Image too large'});
    const name = String(body.name || '').slice(0,60);
    await withStore(event, store => store.setJSON('theme-' + slug, {slug,name,bg,updated:new Date().toISOString()}));
    return reply(200,origin,{ok:true,slug});
  } catch (err) {
    console.error('set-theme error:', err);
    return reply(500,origin,{error:'Could not save background'});
  }
};