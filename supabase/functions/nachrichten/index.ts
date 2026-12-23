// Verschickt fällige Push-Nachrichten. Darf jeder anstoßen: Es geht nur raus, was in der Warteschlange steht.
import { publicKey, send } from './webpush.js';
declare const Deno: any;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'content-type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) || '';
const secretKey = () => env('SUPABASE_SECRET_KEYS') ? JSON.parse(env('SUPABASE_SECRET_KEYS')).default : env('SUPABASE_SERVICE_ROLE_KEY');
async function rpc(fn: string, args: unknown) {
  const k = secretKey();
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args), headers: { 'content-type': 'application/json', apikey: k, ...(k.startsWith('eyJ') ? { authorization: `Bearer ${k}` } : {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return t ? JSON.parse(t) : null;
}
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!env('VAPID_KEY')) return json({ key: null, sent: 0 });
    const jwk = JSON.parse(env('VAPID_KEY')), b = await req.json().catch(() => ({}));
    if (b.action === 'key') return json({ key: publicKey(jwk) });
    const list = await rpc('svc_push_claim', {});
    let sent = 0;
    await Promise.all(list.map(async (m: any) => {
      try { const r = await send(m, jwk, env('APP_URL')); if (r === 'weg') await rpc('svc_push_gone', { p_endpoint: m.endpoint }); else if (r) sent++; }
      catch (e) { console.error('Push', (e as Error).message); }
    }));
    return json({ sent });
  } catch (e) { console.error(e); return json({ message: 'Nachrichten konnten nicht verschickt werden.' }, 500); }
});
