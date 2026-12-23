import test from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto'; import * as ece from 'http_ece';
import { setup } from './helpers.mjs'; import { rpc } from '../tools/dev-db.mjs';
import { encrypt, vapid, publicKey } from '../supabase/functions/nachrichten/webpush.js'; import { parseTable } from '../supabase/functions/spielplan/parse.js';
const T = await setup(); const { db, ids, as, at, fails, q, role, team } = T;
const II = await team('Dart-Schützen Gomaringen II'); await role('Luchs', 'Teamcaptain', 'Dart-Schützen Gomaringen II');
const K = 'B' + 'a'.repeat(86), A = 'b'.repeat(22), svc = (f, a = {}) => rpc(db, f, a, { role: 'service_role' });
const claim = async () => (await svc('svc_push_claim')).map(m => [m.endpoint.split('/').pop(), m.title]).sort((a, b) => (a + '').localeCompare(b + ''));
const sub = n => as(n, 'push_subscribe', { p_endpoint: 'https://fcm.googleapis.com/test/' + n, p_p256dh: K, p_auth: A });

test('Anmeldung nur für echte Push-Dienste, Warteschlange nur für den Server', async () => {
  for (const u of ['http://fcm.googleapis.com/x', 'https://boese.de/x', 'https://fcm.googleapis.com.boese.de/x', 'https://localhost/x']) await fails(as('Otter', 'push_subscribe', { p_endpoint: u, p_p256dh: K, p_auth: A }), /nicht unterstützt/);
  for (const n of ['Dachs', 'Igel', 'Otter', 'Luchs']) await sub(n);
  for (const f of ['svc_push_claim', 'svc_teams']) await fails(as('Chef', f), /permission denied/);
  await as('Otter', 'push_unsubscribe', { p_endpoint: 'https://fcm.googleapis.com/test/Igel' });
  assert.equal((await q('select 1 from app.push_subs')).length, 4, 'fremdes Gerät bleibt angemeldet');
});
test('Forderung, Antwort und Ergebnis', async () => {
  await at('2027-01-04 20:00'); await claim();
  const c = await as('Dachs', 'challenge', { p_opponent: ids.Igel }); assert.deepEqual(await claim(), [['Igel', 'Dachs fordert dich']]); assert.deepEqual(await claim(), []);
  await as('Igel', 'answer_challenge', { p_id: c, p_answer: 'annehmen' }); assert.deepEqual(await claim(), [['Dachs', 'Igel nimmt an']]);
  await as('Dachs', 'report_result', { p_id: c, p_c: 0, p_o: 3 }); assert.deepEqual(await claim(), [['Igel', 'Bitte Ergebnis bestätigen']]);
});
test('Aufstellung, Verlegung, Absage und Abschalten', async () => {
  await q('insert into app.member_teams values ($1,$2),($3,$2)', [ids.Otter, II, ids.Igel]);
  const e = (await q(`select id, title from app.events where team_id=$1 and occurs_on='2027-01-26'`, [II]))[0];
  await as('Luchs', 'set_lineup', { p_event: e.id, p_members: [ids.Otter, ids.Luchs] }); assert.deepEqual(await claim(), [['Otter', 'Du spielst: ' + e.title]]);
  await as('Luchs', 'set_lineup', { p_event: e.id, p_members: [ids.Otter, ids.Luchs] }); assert.deepEqual(await claim(), []);
  await as('Luchs', 'set_lineup', { p_event: e.id, p_members: [ids.Luchs] }); assert.deepEqual(await claim(), [['Otter', 'Nicht mehr aufgestellt']]);
  await as('Igel', 'set_signup', { p_event: e.id, p_status: 'nein' });
  const p = { id: e.id, kind: 'spiel', title: e.title, team_id: II, starts: '2027-01-27T20:00', ends: '2027-01-27T23:00', home: true, opponent: 'x' };
  await as('Luchs', 'save_event', { p }); assert.deepEqual(await claim(), [['Otter', 'Verlegt: ' + e.title]]);
  await as('Luchs', 'save_event', { p: { ...p, note: 'neu' } }); assert.deepEqual(await claim(), []);
  await as('Otter', 'push_prefs', { p_off: ['aenderung', 'quatsch'] }); await as('Luchs', 'save_event', { p: { ...p, cancelled: true } }); assert.deepEqual(await claim(), []);
  await as('Otter', 'push_prefs', { p_off: [] });
});
test('Verlegung durch den nächtlichen Abgleich, Tabelle wird gespeichert', async () => {
  const m = { key: '2026/2027|50|18', date: '2027-03-23', round: 18, home: true, opponent: '1. DC Göppingen V', result: null };
  await svc('svc_import', { p_team: II, p_matches: [m], p_table: [{ rank: 1, name: 'Neu' }] });
  assert.deepEqual((await claim()).map(x => x[0]), ['Igel', 'Luchs', 'Otter']);
  await svc('svc_import', { p_team: II, p_matches: [m], p_table: [] }); assert.deepEqual(await claim(), []);
  assert.equal((await q('select league_table t from app.teams where id=$1', [II]))[0].t[0].name, 'Neu', 'leere Tabelle überschreibt nichts');
});
test('Erinnerung am Vorabend, einmal, nur ohne Antwort', async () => {
  const e = (await q(`select id from app.v_events where kind='training' and occurs_on='2027-01-11'`))[0];
  await at('2027-01-10 17:59'); await claim(); await as('Otter', 'set_signup', { p_event: e.id, p_status: 'ja' });
  await at('2027-01-10 18:00'); assert.deepEqual((await claim()).map(x => x[0]), ['Dachs', 'Igel', 'Luchs']); assert.deepEqual(await claim(), []);
});
test('Verschlüsselung ist für Geräte lesbar, Signatur gültig', async () => {
  const dev = crypto.createECDH('prime256v1'); dev.generateKeys(); const auth = crypto.randomBytes(16);
  const c = await encrypt('Grüße 🎯', dev.getPublicKey('base64url'), auth.toString('base64url'));
  assert.equal(ece.decrypt(Buffer.from(c), { version: 'aes128gcm', privateKey: dev, authSecret: auth.toString('base64url') }).toString(), 'Grüße 🎯');
  const { privateKey, publicKey: pk } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = privateKey.export({ format: 'jwk' });
  const h = await vapid('https://web.push.apple.com/abc', jwk, 'https://x.de/'), [, t, k] = h.match(/^vapid t=(.+), k=(.+)$/), [a, b, s] = t.split('.');
  assert.equal(k, publicKey(jwk)); assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://web.push.apple.com');
  assert.ok(crypto.verify('sha256', Buffer.from(a + '.' + b), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});
test('Tabelle lesen, auch wenn sie fehlt', () => {
  const row = a => a.map(x => `<div>${x}</div>`).join('');
  assert.deepEqual(parseTable(row(['Platz', 'Mannschaft', 'Spiele', 'Punkte', 'Sets', 'G', 'U', 'V', 1, 'A I', 2, 4, 15, ':', 5, 2, 0, 0, 1, 'B', 2, 0, 5, '&nbsp;:&nbsp;', 15, 0, 0, 2, 'Spieltag 1'])).map(r => [r.rank, r.name, r.points, r.sa]), [[1, 'A I', 4, 5], [1, 'B', 0, 15]]);
  assert.deepEqual(parseTable('<p>Wartung</p>'), []);
});
test('Sicherung und Wiederherstellung', async () => {
  await fails(as('Luchs', 'export_data'), /Berechtigung/);
  const b = JSON.parse(JSON.stringify(await as('Chef', 'export_data'))); assert.ok(!JSON.stringify(b).includes('push.googleapis') && !b.data.push_subs);
  await q('delete from app.board'); await q(`delete from app.members where display_name='Otter'`); await q('delete from auth.users where id=$1', [T.users.Specht]);
  await q('select app.restore($1::jsonb)', [JSON.stringify(b)]);
  const n = JSON.parse(JSON.stringify(await as('Chef', 'export_data')));
  for (const t of Object.keys(b.data)) { const s = x => x.map(r => JSON.stringify(t === 'members' ? { ...r, user_id: null } : r)).sort(); assert.deepEqual(s(n.data[t]), s(b.data[t]), t); }
  assert.equal(n.data.members.find(m => m.display_name === 'Specht').user_id, null); assert.ok(n.data.members.find(m => m.display_name === 'Chef').user_id);
  await as('Leiter', 'board_admin', { p_action: 'compact' }); // Verlauf läuft weiter
  await assert.rejects(q(`select app.restore('{"app":"x"}')`), /keine Sicherung/); await assert.rejects(q('select app.restore($1::jsonb)', [JSON.stringify({ ...b, data: {} })]), /fehlt/);
  assert.ok((await q('select 1 from app.members')).length > 10);
});
