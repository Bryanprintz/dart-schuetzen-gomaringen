// Konten: Registrierung, Einladung mit generiertem Passwort, Passwort vergessen, Mitglied löschen
declare const Deno: any;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'content-type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) || '';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const secretKey = () => env('SUPABASE_SECRET_KEYS') ? JSON.parse(env('SUPABASE_SECRET_KEYS')).default : env('SUPABASE_SERVICE_ROLE_KEY');
async function call(path: string, method: string, body?: unknown, user?: Request) {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (user) { h.apikey = user.headers.get('apikey') || ''; h.authorization = user.headers.get('authorization') || ''; }
  else { h.apikey = secretKey(); if (h.apikey.startsWith('eyJ')) h.authorization = `Bearer ${h.apikey}`; }
  const r = await fetch(env('SUPABASE_URL') + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  const b = text ? JSON.parse(text) : null;
  if (!r.ok) throw new Error(b?.message || b?.msg || b?.error_description || `Fehler ${r.status}`);
  return b;
}
const rpc = (fn: string, args: unknown, user?: Request) => call(`/rest/v1/rpc/${fn}`, 'POST', args, user);

// 12 gut lesbare Zeichen (ohne 0/O, 1/l/I), rund 69 Bit Zufall
function makePassword() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  while (s.length < 12) { const n = crypto.getRandomValues(new Uint8Array(1))[0]; if (n < 224) s += abc[n % 56]; }
  return s.match(/.{4}/g)!.join('-');
}

async function mail(to: string, name: string, subject: string, paragraphs: string[], button: [string, string]) {
  if (!env('BREVO_API_KEY') || !env('MAIL_FROM')) return false;
  const html = `<div style="font-family:Arial,sans-serif;background:#0a0d0b;padding:24px"><div style="max-width:480px;margin:auto;background:#ffffff;border:1px solid #123d2b;border-radius:10px;padding:28px;color:#111">
<h2 style="margin:0 0 16px;color:#123d2b">Dart-Schützen Gomaringen</h2><p>Hallo ${esc(name)},</p>${paragraphs.map((p) => `<p style="line-height:1.5">${p}</p>`).join('')}
<p style="margin:24px 0"><a href="${esc(button[1])}" style="background:#123d2b;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${esc(button[0])}</a></p></div></div>`;
  const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': env('BREVO_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ sender: { name: 'Dart-Schützen Gomaringen', email: env('MAIL_FROM') }, to: [{ email: to, name }], subject, htmlContent: html }) });
  if (!r.ok) console.error('Brevo', r.status, await r.text());
  return r.ok;
}

async function recover(email: string, first: string) {
  const name = await rpc('svc_recovery', { p_email: email });
  if (!name) return;
  const l = await call('/auth/v1/admin/generate_link', 'POST', { type: 'recovery', email });
  await mail(email, name, 'Passwort zurücksetzen', [first + 'über den Button legst du ein neues Passwort fest. Der Link gilt eine Stunde.',
    'Du hast das nicht angefordert? Dann ignoriere diese E-Mail einfach.'], ['Neues Passwort festlegen', `${env('APP_URL')}#/neues-passwort/${l.hashed_token || l.properties?.hashed_token}`]);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    const appUrl = env('APP_URL');

    if (b.action === 'einladen') {
      const m = await rpc('invite_check', { p_member: b.member_id, p_email: b.email }, req);
      const password = makePassword();
      const data = { email: m.email, password, email_confirm: true };
      let id = m.user_id;
      if (id) await call(`/auth/v1/admin/users/${id}`, 'PUT', data);
      else {
        id = (await call('/auth/v1/admin/users', 'POST', data)).id;
        try { await rpc('svc_link', { p_member: m.member_id, p_user: id, p_email: m.email }); }
        catch (e) { await call(`/auth/v1/admin/users/${id}`, 'DELETE'); throw e; }
      }
      if (m.user_id) await rpc('svc_link', { p_member: m.member_id, p_user: id, p_email: m.email });
      const mailed = await mail(m.email, m.name, m.user_id ? 'Dein neues Passwort' : 'Einladung zur Vereins-App', [
        m.user_id ? 'für dich wurde ein neues Passwort erstellt.' : 'du bist zur Vereins-App der Dart-Schützen Gomaringen eingeladen. Dort siehst du Termine, Aufstellungen und das Brettle.',
        `E-Mail: <b>${esc(m.email)}</b><br>Passwort: <b style="font-family:monospace;font-size:16px">${password}</b>`,
        'Nach der ersten Anmeldung legst du dein eigenes Passwort fest.'], ['Zur App', appUrl]);
      // Ohne Mailversand bekommt die einladende Person das Passwort zum Weitergeben
      return json({ mailed, password: mailed ? undefined : password });
    }

    if (b.action === 'vergessen') {
      const email = String(b.email || '').trim().toLowerCase();
      await recover(email, '');
      return json({ ok: true }); // verrät nicht, ob die Adresse bekannt ist
    }

    if (b.action === 'registrieren') {
      const r = await rpc('svc_register', { p_email: String(b.email || ''), p_name: String(b.name || '') });
      if (r.mail === 'vorhanden') await recover(r.email, 'du hast schon ein Konto. Falls du dein Passwort nicht mehr weißt: ');
      if (r.mail === 'neu' && !await mail(r.email, r.name, 'Registrierung abschließen', ['du hast dich in der Vereins-App registriert. Über den Button bestätigst du deine E-Mail-Adresse und legst dein Passwort fest. Der Link gilt zwei Tage.',
        'Du warst das nicht? Dann ignoriere diese E-Mail einfach.'], ['Registrierung abschließen', `${appUrl}#/registrieren/${r.token}`])) throw new Error('Die E-Mail konnte nicht verschickt werden. Bitte versuche es später noch einmal.');
      return json({ ok: true }); // verrät nicht, ob die Adresse bekannt ist
    }

    if (b.action === 'abschliessen') {
      const password = String(b.password || '');
      if (password.length < 8) throw new Error('Das Passwort braucht mindestens 8 Zeichen.');
      const email = /^[0-9a-f-]{36}$/.test(b.token) && await rpc('svc_register_open', { p_token: b.token });
      if (!email) throw new Error('Der Link ist abgelaufen oder wurde schon benutzt.');
      const { id } = await call('/auth/v1/admin/users', 'POST', { email, password, email_confirm: true });
      try { await rpc('svc_register_done', { p_token: b.token, p_user: id }); }
      catch (e) { await call(`/auth/v1/admin/users/${id}`, 'DELETE'); throw e; }
      return json({ email });
    }

    if (b.action === 'freischalten') {
      const m = await rpc('approve_registration', { p_id: b.id, p_member: b.member_id || null, p_name: String(b.name || ''), p_teams: b.teams || [] }, req);
      const mailed = await mail(m.email, m.name, 'Dein Konto ist freigeschaltet', ['du kannst dich jetzt mit deiner E-Mail-Adresse und deinem Passwort anmelden.'], ['Zur App', appUrl]);
      return json({ mailed });
    }

    if (b.action === 'ablehnen') {
      const user = await rpc('reject_check', { p_id: b.id }, req);
      await call(`/auth/v1/admin/users/${user}`, 'DELETE'); // die Registrierung verschwindet mit
      return json({ ok: true });
    }

    if (b.action === 'loeschen') {
      const { user_id } = await rpc('remove_check', { p_member: b.member_id }, req);
      await rpc('svc_remove', { p_member: b.member_id });
      if (user_id) await call(`/auth/v1/admin/users/${user_id}`, 'DELETE');
      return json({ ok: true });
    }
    return json({ message: 'Unbekannte Aktion' }, 400);
  } catch (e) { return json({ message: (e as Error).message }, 400); }
});
