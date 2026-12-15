// Local preview server for browser testing: static files + the Netlify functions with an
// in-memory store and a fake Resend. Usage: node tests/dev-server.js [port] [command-center-dir]
const http = require('http'), fs = require('fs'), path = require('path'), Module = require('module');
const mem = new Map();
const store = { get: async (k) => (mem.has(k) ? JSON.parse(mem.get(k)) : null), setJSON: async (k, v) => mem.set(k, JSON.stringify(v)),
  delete: async (k) => mem.delete(k), list: async ({ prefix }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
const orig = Module._load;
Module._load = function (r, p, ...a) { return /_store(\.js)?$/.test(r) ? { withStore: async (_e, f) => f(store) } : orig.call(this, r, p, ...a); };
const sent = [];
global.fetch = async (u, o) => { if (String(u).includes('resend.com')) { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, text: async () => '' }; } throw new Error('net ' + u); };
process.env.RESEND_API_KEY = 're_x'; process.env.OWNER_KEY = 'owner-secret-test-key-1234567890';
const root = path.join(__dirname, '..'), cc = process.argv[3] || '';
const types = { '.html': 'text/html', '.png': 'image/png', '.js': 'text/javascript', '.json': 'application/json' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'); let chunks = [];
  req.on('data', (c) => chunks.push(c)); req.on('end', async () => {
    if (url.pathname === '/__sent') { res.end(JSON.stringify(sent)); return; }
    if (url.pathname.startsWith('/.netlify/functions/')) {
      const name = url.pathname.split('/').pop();
      try {
        const h = require(path.join(root, 'netlify/functions', name + '.js')).handler;
        const r = await h({ httpMethod: req.method, headers: req.headers, body: Buffer.concat(chunks).toString() || null, queryStringParameters: {} });
        res.writeHead(r.statusCode, r.headers || {}); res.end(r.body || ''); return;
      } catch (e) { res.writeHead(500); res.end(String(e)); return; }
    }
    let p = url.pathname === '/start' ? '/start.html' : url.pathname;
    let file = p.startsWith('/cc/') ? path.join(cc, p.slice(4)) : path.join(root, p === '/' ? 'index.html' : p);
    fs.readFile(file, (err, data) => { if (err) { res.writeHead(404); res.end('nf'); } else { res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' }); res.end(data); } });
  });
}).listen(+process.argv[2] || 8899, () => console.log('up'));
