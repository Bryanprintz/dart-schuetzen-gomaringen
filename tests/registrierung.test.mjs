import test from 'node:test'; import assert from 'node:assert/strict'; import { setup } from './helpers.mjs'; import { rpc } from '../tools/dev-db.mjs';
const T = await setup(); const { db, ids, as, at, fails, q, role, team } = T;
const svc = (f, a = {}) => rpc(db, f, a, { role: 'service_role' });
const reg = (e, n = 'Max Muster') => svc('svc_register', { p_email: e, p_name: n });
const done = async e => { const r = await reg(e); const u = (await q('insert into auth.users(email) values ($1) returning id', [r.email]))[0].id; await svc('svc_register_done', { p_token: r.token, p_user: u }); return { u, id: (await q('select id from app.registrations where user_id=$1', [u]))[0].id }; };
const state = u => rpc(db, 'app_state', {}, { user: u });
await at('2027-01-04 20:00');

test('Eingaben, Wartezeit und Tageslimit', async () => {
  await fails(reg('quatsch'), /gültige/); for (const n of ['', 'http://x', 'Jetzt boese.de', 'a@b', 'x'.repeat(41)]) await fails(reg('a@b.de', n), /Vor- und Nachnamen/);
  const a = await reg(' Neu@Mail.de ', 'Jürgen K. Groß'); assert.equal(a.mail, 'neu'); assert.equal(a.email, 'neu@mail.de');
  assert.equal((await reg('neu@mail.de')).mail, null);
  await at('2027-01-04 20:06'); const b = await reg('neu@mail.de'); assert.notEqual(b.token, a.token);
  assert.equal(await svc('svc_register_open', { p_token: a.token }), null, 'alter Link ungültig'); assert.equal(await svc('svc_register_open', { p_token: b.token }), 'neu@mail.de');
  await at('2027-01-06 20:07'); assert.equal(await svc('svc_register_open', { p_token: b.token }), null, 'nach zwei Tagen abgelaufen');
  await at('2027-01-04 20:10'); for (let i = 1; i < 40; i++) await reg(`m${i}@x.de`); await fails(reg('zuviel@x.de'), /morgen/); await q('delete from app.registrations');
  assert.equal((await reg('dachs@test.de')).mail, 'vorhanden');
});
test('Wartende sehen nichts und dürfen nichts', async () => {
  const { u, id } = await done('warte@x.de'); const s = await state(u);
  assert.deepEqual(Object.keys(s).sort(), ['me', 'waiting']); assert.equal(s.waiting.email, 'warte@x.de');
  for (const [f, a] of [['export_data', {}], ['challenge', { p_opponent: ids.Igel }], ['approve_registration', { p_id: id, p_member: null, p_name: 'x', p_teams: [] }], ['reject_check', { p_id: id }], ['new_calendar_token', {}]]) await fails(rpc(db, f, a, { user: u }), /melde dich an/);
  await fails(rpc(db, 'svc_register', { p_email: 'a@b.de', p_name: 'x' }, { user: u }), /permission denied/); await fails(as(null, 'svc_register_open', { p_token: id }), /permission denied/);
  await fails(as('Dachs', 'approve_registration', { p_id: id, p_member: null, p_name: 'x', p_teams: [] }), /Berechtigung/);
  assert.deepEqual((await as('Dachs', 'app_state')).registrations, []); assert.equal((await as('Chef', 'app_state')).registrations.length, 1);
  await fails(as('Chef', 'invite_check', { p_member: ids.Neu, p_email: 'warte@x.de' }), /registriert/);
  await q('delete from auth.users where id=$1', [await as('Chef', 'reject_check', { p_id: id })]); assert.equal((await q('select 1 from app.registrations')).length, 0);
});
test('Verknüpfen mit vorhandenem Spieler behält Brettle-Platz', async () => {
  const { u, id } = await done('alt@x.de'), ap = (m, w = 'Chef') => as(w, 'approve_registration', { p_id: id, p_member: m, p_name: '', p_teams: [] });
  await fails(ap(ids.Igel), /schon ein Konto/); await q('update app.members set user_id=null, email=null where id in ($1,$2)', [ids.Fuchs, ids.Leiter]);
  await role('Dachs', 'Vorstand'); await role('Leiter', 'Admin'); await fails(ap(ids.Leiter, 'Dachs'), /höhere Rechte/);
  await ap(ids.Fuchs, 'Dachs'); const s = await state(u); assert.equal(s.me.id, ids.Fuchs); assert.equal(s.board.find(b => b.member_id === ids.Fuchs).slot, 6); assert.equal(s.me.must_change_password, false);
  await fails(ap(ids.Adler), /nicht mehr/);
});
test('Neuen Spieler anlegen, mit Mannschaft', async () => {
  const { u, id } = await done('frisch@x.de'), t = await team('Dart-Schützen Gomaringen II');
  await fails(as('Chef', 'approve_registration', { p_id: id, p_member: null, p_name: ' ', p_teams: [] }), /Namen/);
  await as('Chef', 'approve_registration', { p_id: id, p_member: null, p_name: 'Maxi', p_teams: [t] });
  const s = await state(u), m = s.members.find(x => x.id === s.me.id); assert.equal(m.name, 'Maxi'); assert.equal(m.full_name, 'Max Muster'); assert.deepEqual(m.teams, [t]); assert.deepEqual(m.roles, []);
});
test('Verwaltung bekommt eine Nachricht', async () => {
  await as('Chef', 'push_subscribe', { p_endpoint: 'https://fcm.googleapis.com/test/c', p_p256dh: 'B' + 'a'.repeat(86), p_auth: 'b'.repeat(22) });
  await done('push@x.de'); assert.deepEqual((await svc('svc_push_claim')).map(x => x.title).filter(x => !x.startsWith('Bist')), ['Neue Registrierung: Max Muster']);
});
