// Kalender-Abo: /functions/v1/kalender?token=...
declare const Deno: any;
Deno.serve(async (req: Request) => {
  const token = new URL(req.url).searchParams.get('token') || '';
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response('Ungültiger Link', { status: 400 });
  const keys = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  const key = keys ? JSON.parse(keys).default : Deno.env.get('SUPABASE_ANON_KEY');
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/calendar_feed`, { method: 'POST', body: JSON.stringify({ p_token: token }), headers: { 'content-type': 'application/json', apikey: key } });
  const ics = r.ok ? await r.json() : null;
  if (!ics) return new Response('Kalender nicht gefunden', { status: 404 });
  return new Response(ics, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="dart-schuetzen.ics"', 'cache-control': 'max-age=900' } });
});
