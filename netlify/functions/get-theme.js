// get-theme.js
// Public read-only endpoint for saved backgrounds; Command Center may read via CORS.
const { withStore } = require('./_store');
const SLUG_RE = /^[a-z0-9-]{1,40}$/;
const ALLOWED_ORIGIN = 'https://illins1.github.io';
function headers(origin) {
  const h = { 'Content-Type':'application/json', 'Cache-Control':'no-cache', 'Vary':'Origin' };
  if (origin === ALLOWED_ORIGIN) { h['Access-Control-Allow-Origin']=ALLOWED_ORIGIN; h['Access-Control-Allow-Methods']='GET, OPTIONS'; h['Access-Control-Allow-Headers']='Content-Type'; }
  return h;
}
exports.handler = async (event) => {
  const origin = event.headers && (event.headers.origin || event.headers.Origin);
  if (event.httpMethod === 'OPTIONS') return { statusCode:204, headers:headers(origin), body:'' };
  if (event.httpMethod !== 'GET') return { statusCode:405, headers:headers(origin), body:JSON.stringify({error:'Method not allowed'}) };
  const slug = ((event.queryStringParameters && event.queryStringParameters.slug) || 'default').toLowerCase();
  if (!SLUG_RE.test(slug)) return { statusCode:400, headers:headers(origin), body:JSON.stringify({error:'Bad slug'}) };
  try {
    const rec = await withStore(event, store => store.get('theme-' + slug, { type:'json' }));
    return { statusCode:200, headers:headers(origin), body:JSON.stringify(rec || {slug,bg:null}) };
  } catch (err) {
    console.error('get-theme error:', err);
    return { statusCode:200, headers:headers(origin), body:JSON.stringify({slug,bg:null}) };
  }
};