// Web Push nach RFC 8291 (Verschlüsselung) und RFC 8292 (VAPID), nur mit WebCrypto
const te = new TextEncoder();
export const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
export const publicKey = jwk => b64u(cat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y)));

export async function encrypt(text, p256dh, auth) {
  const ua = unb64u(p256dh), EC = { name: 'ECDH', namedCurve: 'P-256' };
  const own = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, EC, false, []) }, own.privateKey, 256));
  const ikm = await hkdf(unb64u(auth), shared, cat(te.encode('WebPush: info\0'), ua, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, cat(te.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, data);
}
export async function vapid(endpoint, jwk, sub) {
  const part = o => b64u(te.encode(JSON.stringify(o)));
  const body = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub });
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `vapid t=${body}.${b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(body)))}, k=${publicKey(jwk)}`;
}
// true = zugestellt, 'weg' = Gerät gibt es nicht mehr, false = Fehler
export async function send(m, jwk, sub) {
  const r = await fetch(m.endpoint, { method: 'POST', body: await encrypt(JSON.stringify({ title: m.title, body: m.body, url: m.url }), m.p256dh, m.auth), signal: AbortSignal.timeout(10_000),
    headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '43200', urgency: 'high', authorization: await vapid(m.endpoint, jwk, sub) } });
  if (r.status === 404 || r.status === 410) return 'weg';
  if (!r.ok) console.error('Push', new URL(m.endpoint).host, r.status, (await r.text()).slice(0, 200));
  return r.ok;
}
