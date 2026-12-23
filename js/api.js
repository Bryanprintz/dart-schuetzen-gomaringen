import * as cfg from './config.js';
// Der lokale Testserver übernimmt, solange die App unter localhost läuft
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const URL_ = local ? location.origin : cfg.SUPABASE_URL;
const KEY = local ? 'dev' : cfg.SUPABASE_KEY;
export const configured = !!URL_ && !!KEY;

const STORE = 'dsg-session';
let session = null;
try { session = JSON.parse(localStorage.getItem(STORE)); } catch { /* leer */ }
const keep = s => { session = s; try { s ? localStorage.setItem(STORE, JSON.stringify(s)) : localStorage.removeItem(STORE); } catch { /* privater Modus */ } };
export const loggedIn = () => !!session;

const DE = { 'Invalid login credentials': 'E-Mail oder Passwort stimmt nicht.', 'New password should be different from the old password.': 'Das neue Passwort muss sich vom alten unterscheiden.',
  'Token has expired or is invalid': 'Der Link ist abgelaufen. Bitte fordere einen neuen an.', 'Email link is invalid or has expired': 'Der Link ist abgelaufen. Bitte fordere einen neuen an.' };

async function http(path, { method = 'POST', body, token } = {}) {
  let r;
  try {
    r = await fetch(URL_ + path, { method, headers: { apikey: KEY, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('Keine Verbindung. Bitte prüfe dein Internet.'); }
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = { message: t }; }
  if (!r.ok) {
    const raw = b?.message || b?.msg || b?.error_description || `Fehler ${r.status}`;
    throw Object.assign(new Error(DE[raw] || raw), { status: r.status });
  }
  return b;
}
const take = s => keep({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + s.expires_in * 1000 });

let refreshing = null;
async function token(force = false) {
  if (!session) return null;
  if (!force && session.expires_at - Date.now() > 60_000) return session.access_token;
  refreshing ??= http('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refresh_token } })
    .then(take, e => { if (e.status >= 400 && e.status < 500 && e.status !== 429) keep(null); throw e; }).finally(() => { refreshing = null; });
  await refreshing;
  return session.access_token;
}
// Lehnt der Server die Anmeldung ab: einmal erneuern. Klappt das nicht, ist die Person abgemeldet.
async function authed(path, opt) {
  const t = await token();
  try { return await http(path, { ...opt, token: t }); }
  catch (e) {
    if (e.status !== 401 || !t) throw e;
    try { return await http(path, { ...opt, token: await token(true) }); }
    catch (x) { if (x.status === 401) keep(null); throw session ? x : new Error('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.'); }
  }
}
export const rpc = (fn, args = {}) => authed('/rest/v1/rpc/' + fn, { body: args });
export const fn = (name, body) => authed('/functions/v1/' + name, { body });
export const login = async (email, password) => take(await http('/auth/v1/token?grant_type=password', { body: { email: email.trim(), password } }));
export const checkPassword = (email, password) => http('/auth/v1/token?grant_type=password', { body: { email, password } });
export const setPassword = password => authed('/auth/v1/user', { method: 'PUT', body: { password } });
export const verifyRecovery = async hash => take(await http('/auth/v1/verify', { body: { type: 'recovery', token_hash: hash } }));
export async function logout() { const t = session?.access_token; keep(null); if (t) await http('/auth/v1/logout?scope=local', { token: t }).catch(() => {}); }
