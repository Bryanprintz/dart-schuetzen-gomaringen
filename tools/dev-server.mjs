// Lokaler Testserver: echte SQL-Dateien und echte Server-Funktionen, aber Daten nur im Arbeitsspeicher.
// E-Mails werden nicht verschickt, sondern unter /dev/mails angezeigt.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { randomUUID } from 'node:crypto';
import { createDb, rpc } from './dev-db.mjs';
const PORT = +process.env.PORT || 8740, ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), base = `http://localhost:${PORT}`;
const db = await createDb(), tokens = new Map(), recov = new Map(), mails = [], fns = {};
const env = { SUPABASE_URL: base, SUPABASE_SECRET_KEYS: '{"default":"dev-secret"}', SUPABASE_PUBLISHABLE_KEYS: '{"default":"dev"}', BREVO_API_KEY: process.env.BREVO_API_KEY || 'dev', MAIL_FROM: 'test@localhost', APP_URL: base + '/', CRON_SECRET: 'dev-cron' };
{ const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']), { x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey); env.VAPID_KEY = JSON.stringify({ x, y, d }); }
const pushes = [];
let cur; globalThis.Deno = { env: { get: k => env[k] }, serve: h => { fns[cur] = h; } };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { if (String(u) === 'https://api.brevo.com/v3/account') return new Response('{}', { status: o.headers['api-key'] === 'dev' ? 200 : 401 });
  if (String(u).startsWith('https://api.brevo.com')) { mails.unshift(JSON.parse(o.body)); return new Response('{}', { status: 201 }); }
  if (/^https:\/\/fcm\.googleapis\.com\/test\//.test(u)) { if (String(u).endsWith('/weg')) return new Response('', { status: 410 }); pushes.push({ url: u, headers: o.headers, body: Buffer.from(o.body).toString('base64') }); return new Response('', { status: 201 }); }
 return realFetch(u, o); };
for (cur of ['konto', 'kalender', 'spielplan', 'nachrichten']) await import(`../supabase/functions/${cur}/index.ts`);
const one = async (s, p) => (await db.query(s, p)).rows[0];
await one(`insert into auth.users(email, password) values ('admin@test.de', 'admin-test-1')`);
await db.query(`select app.bootstrap_admin('admin@test.de', 'Bryan')`);
const sess = id => { const a = randomUUID(), r = randomUUID(); tokens.set(a, id); tokens.set(r, id); return { access_token: a, refresh_token: r, expires_in: 3600 }; };
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, base), send = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
  try {
    let raw = ''; for await (const c of req) raw += c; const b = raw && req.headers['content-type']?.includes('json') ? JSON.parse(raw) : {};
    const p = u.pathname, uid = tokens.get((req.headers.authorization || '').replace('Bearer ', '')), svc = req.headers.apikey === 'dev-secret'; let m;
    if (req.headers.authorization && !uid) return send(401, { message: 'JWT expired' }); // wie Supabase
    if ((m = p.match(/^\/rest\/v1\/rpc\/(\w+)$/))) return send(200, await rpc(db, m[1], b, svc ? { role: 'service_role' } : { user: uid }));
    if ((m = p.match(/^\/functions\/v1\/(\w+)$/))) { const r = await fns[m[1]](new Request(base + req.url, { method: req.method, headers: req.headers, body: raw || undefined })); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
    if (p === '/auth/v1/token') { if (b.refresh_token) return tokens.has(b.refresh_token) ? send(200, sess(tokens.get(b.refresh_token))) : send(400, { msg: 'Invalid Refresh Token' });
      const x = await one('select id from auth.users where email=lower($1) and password=$2', [b.email, b.password]); return x ? send(200, sess(x.id)) : send(400, { msg: 'Invalid login credentials' }); }
    if (p === '/auth/v1/user' && uid) { await one('update auth.users set password=$1 where id=$2', [b.password, uid]); return send(200, {}); }
    if (p === '/auth/v1/verify') { const id = recov.get(b.token_hash); recov.delete(b.token_hash); return id ? send(200, sess(id)) : send(403, { msg: 'Email link is invalid or has expired' }); }
    if (p === '/auth/v1/logout') return send(200, {});
    if (svc && p === '/auth/v1/admin/generate_link') { const h = randomUUID(); recov.set(h, (await one('select id from auth.users where email=$1', [b.email])).id); return send(200, { hashed_token: h }); }
    if (svc && p === '/auth/v1/admin/users') return send(200, await one('insert into auth.users(email,password) values ($1,$2) returning id', [b.email, b.password]));
    if (svc && (m = p.match(/^\/auth\/v1\/admin\/users\/(.+)$/))) { if (req.method === 'DELETE') await one('delete from auth.users where id=$1', [m[1]]); else await one('update auth.users set email=$1,password=$2 where id=$3', [b.email, b.password, m[1]]); return send(200, { id: m[1] }); }
    if (p === '/dev/pushes') return send(200, pushes);
    if (p === '/dev/mails') { res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' }); return res.end('<title>Test-Postfach</title><h1>Test-Postfach</h1>' + mails.map(x => `<h3>An ${x.to[0].email}: ${x.subject}</h3>${x.htmlContent}`).join('')); }
    const f = path.join(ROOT, p === '/' ? 'index.html' : decodeURIComponent(p));
    if (!f.startsWith(ROOT) || /[\\/](privat|node_modules|\.)/.test(f.slice(ROOT.length)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, { message: 'Nicht gefunden' });
    res.writeHead(200, { 'content-type': (T[path.extname(f)] || 'text/plain') + ';charset=utf-8', 'cache-control': 'no-store' }); res.end(fs.readFileSync(f));
  } catch (e) { send(400, { message: e.message }); }
}).listen(PORT, '127.0.0.1', () => console.log(`Test-App: ${base}  Anmeldung: admin@test.de / admin-test-1`));
setInterval(() => realFetch(base + '/functions/v1/nachrichten', { method: 'POST', body: '{}' }).catch(() => {}), 60_000).unref();
