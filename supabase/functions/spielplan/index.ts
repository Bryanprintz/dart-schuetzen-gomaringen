// Holt Spielplan, Ergebnisse und Tabelle vom DVOS: per Knopf für eine Mannschaft oder nachts für alle.
import { parseLeague, parseRlt, parseTable } from './parse.js';
declare const Deno: any;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'content-type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) || '';

async function rpc(fn: string, args: unknown, user?: Request) {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (user) { h.apikey = user.headers.get('apikey') || ''; h.authorization = user.headers.get('authorization') || ''; }
  else { h.apikey = env('SUPABASE_SECRET_KEYS') ? JSON.parse(env('SUPABASE_SECRET_KEYS')).default : env('SUPABASE_SERVICE_ROLE_KEY'); if (h.apikey.startsWith('eyJ')) h.authorization = `Bearer ${h.apikey}`; }
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args), headers: h });
  const b = await r.json();
  if (!r.ok) throw new Error(b.message || 'Fehler');
  return b;
}
async function load(name: string, url: string) {
  const m = String(url).match(/^https:\/\/www\.dvos\.de\/liga\.php\?a_liga=(\d+)(?:&p=\d)?$/);
  if (!m) throw new Error('Bei der Mannschaft ist kein gültiger DVOS-Link hinterlegt.');
  const page = await fetch(`https://www.dvos.de/liga.php?a_liga=${m[1]}&p=1`, { signal: AbortSignal.timeout(20_000) });
  if (!page.ok) throw new Error('Die DVOS-Seite ist gerade nicht erreichbar.');
  const html = await page.text(), matches = parseLeague(html, name, m[1]);
  if (!matches.length) throw new Error(`Keine Spiele für „${name}“ gefunden. Stimmen Name und Link?`);
  return { p_matches: matches, p_table: parseTable(html) };
}
// Brevo-Schlüssel laufen nach 90 Tagen ohne Nutzung ab. Die Abfrage hält ihn aktiv und verschickt nichts.
async function checkBrevo() {
  if (!env('BREVO_API_KEY')) return 'nicht eingerichtet';
  try {
    const r = await fetch('https://api.brevo.com/v3/account', { headers: { 'api-key': env('BREVO_API_KEY') }, signal: AbortSignal.timeout(10_000) });
    if (r.ok) return 'ok';
    console.error('Brevo-Schlüssel', r.status, (await r.text()).slice(0, 200));
    return `Fehler ${r.status}`;
  } catch (e) { console.error('Brevo', (e as Error).message); return 'nicht erreichbar'; }
}
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { team_id, alle } = await req.json();
    if (alle) {
      if (!env('CRON_SECRET') || req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return json({ message: 'Nicht erlaubt' }, 403);
      const out: Record<string, unknown> = {};
      for (const t of await rpc('svc_teams', {})) {
        try { out[t.name] = await rpc('svc_import', { p_team: t.id, ...await load(t.name, t.url) }); }
        catch (e) { out[t.name] = (e as Error).message; console.error(t.name, (e as Error).message); }
      }
      try {
        const p = await fetch('https://www.dvos.de/meldung_rangliste.php', { signal: AbortSignal.timeout(20_000) });
        if (!p.ok) throw new Error('DVOS nicht erreichbar');
        out.Ranglistenturniere = await rpc('svc_import_rlt', { p_list: parseRlt(await p.text()) });
      } catch (e) { out.Ranglistenturniere = (e as Error).message; console.error('Ranglistenturniere', (e as Error).message); }
      out.brevo = await checkBrevo();
      return json(out);
    }
    // Die Datenbank prüft mit dem Login der Person, ob sie das darf
    const t = await rpc('team_url', { p_team: team_id }, req);
    return json({ count: await rpc('import_matches', { p_team: team_id, ...await load(t.name, t.url) }, req) });
  } catch (e) { return json({ message: (e as Error).message }, 400); }
});
