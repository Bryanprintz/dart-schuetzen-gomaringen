import test from 'node:test'; import assert from 'node:assert/strict'; import { setup } from './helpers.mjs'; import { rpc } from '../tools/dev-db.mjs';
const T = await setup(); const { db, ids, as, at, fails, q, role, team } = T;
const I = await team('Dart-Schützen Gomaringen I'), II = await team('Dart-Schützen Gomaringen II');
await role('Luchs', 'Teamcaptain', 'Dart-Schützen Gomaringen I'); await role('Biber', 'Co-Captain', 'Dart-Schützen Gomaringen II'); await role('Kranich', 'Vorstand');
await q(`insert into app.roles(name, permissions) values ('Kassenwart','{members.manage}')`); await role('Igel', 'Kassenwart');
await at('2026-12-28 09:00');
const st = await as('Chef', 'app_state'); const ev = f => st.events.find(f);

test('Ohne Anmeldung nur Brettle', async () => {
  await fails(as(null, 'app_state'), /permission denied/); assert.ok((await as(null, 'public_board')).board.length);
  await fails(rpc(db, 'svc_link', { p_member: ids.Chef, p_user: T.users.Otter, p_email: 'x@y.de' }, { user: T.users.Otter }), /permission denied/);
  await assert.rejects(db.transaction(async t => { await t.exec('set local role authenticated'); await t.query('select * from app.members'); }), /permission denied/);
  const u = (await q(`insert into auth.users(email) values ('fremd@x.de') returning id`))[0].id;
  assert.deepEqual(await rpc(db, 'app_state', {}, { user: u }), { me: null, waiting: null });
});
test('Dienstagstraining entfällt bei Heimspiel, kommt bei Verlegung zurück', async () => {
  const has = async () => (await as('Chef', 'app_state')).events.some(e => e.kind === 'training' && e.occurs_on === '2027-01-26');
  assert.equal(await has(), false); assert.ok(ev(e => e.kind === 'training' && e.occurs_on === '2027-02-16')); // Auswärtsspiel II
  assert.ok(ev(e => e.kind === 'training' && e.occurs_on === '2027-01-25')); // Montag bleibt
  await q(`update app.events set cancelled = true where occurs_on='2027-01-26' and home`); assert.equal(await has(), true);
  await q(`update app.events set cancelled = false where occurs_on='2027-01-26' and home`);
});
test('Anmeldefristen', async () => {
  const m = ev(e => e.kind === 'training' && e.occurs_on === '2027-01-04'), s = ev(e => e.kind === 'spiel' && e.occurs_on === '2027-01-26' && e.home);
  assert.equal(new Date(m.deadline).toISOString(), '2027-01-04T09:00:00.000Z'); assert.equal(new Date(s.deadline).toISOString(), '2027-01-25T09:00:00.000Z');
  await at('2027-01-04 10:00'); await as('Otter', 'set_signup', { p_event: m.id, p_status: 'ja' });
  await at('2027-01-04 10:01'); await fails(as('Otter', 'set_signup', { p_event: m.id, p_status: 'nein' }), /abgelaufen/);
  await fails(as('Otter', 'set_signup', { p_event: s.id, p_status: 'ja', p_member: ids.Specht }), /nur dich selbst/);
  await as('Biber', 'set_signup', { p_event: s.id, p_status: 'ja', p_member: ids.Specht });
  await at('2027-01-25 11:00'); await as('Biber', 'set_signup', { p_event: s.id, p_status: 'nein', p_member: ids.Specht }); await at('2026-12-28 09:00');
});
test('Captain nur für die eigene Mannschaft', async () => {
  const e1 = ev(e => e.team_id === I && e.occurs_on > '2027'), e2 = ev(e => e.team_id === II && e.occurs_on > '2027');
  await as('Luchs', 'set_lineup', { p_event: e1.id, p_members: [ids.Otter, ids.Luchs] });
  await fails(as('Luchs', 'set_lineup', { p_event: e2.id, p_members: [ids.Otter] }), /Berechtigung/); await as('Biber', 'set_lineup', { p_event: e2.id, p_members: [ids.Otter] });
  await fails(as('Otter', 'set_lineup', { p_event: e1.id, p_members: [] }), /Berechtigung/);
  const ev2 = { id: e1.id, kind: 'spiel', title: 'x', team_id: I, starts: '2027-01-21T20:00', ends: '2027-01-21T23:00' };
  await fails(as('Biber', 'save_event', { p: { ...ev2 } }), /Berechtigung/); await fails(as('Luchs', 'save_event', { p: { ...ev2, team_id: II } }), /Berechtigung/);
  await fails(as('Luchs', 'save_event', { p: { ...ev2, id: null, kind: 'training', team_id: null } }), /Berechtigung/);
  await fails(as('Luchs', 'save_roster', { p_team: II, p: { name: 'x' } }), /Berechtigung/); await as('Luchs', 'save_roster', { p_team: I, p: { name: 'Neu Er' } });
});
test('Keine Rechteausweitung', async () => {
  const admin = st.roles.find(r => r.system), cap = st.roles.find(r => r.name === 'Teamcaptain');
  await fails(as('Kranich', 'set_member_roles', { p_member: ids.Kranich, p_roles: [{ role_id: admin.id }] }), /Nur Admins/);
  await fails(as('Kranich', 'set_member_roles', { p_member: ids.Chef, p_roles: [] }), /Admin/);
  await fails(as('Kranich', 'set_member_roles', { p_member: ids.Otter, p_roles: [{ role_id: cap.id }] }), /Mannschaft/);
  await fails(as('Chef', 'set_member_roles', { p_member: ids.Chef, p_roles: [] }), /mindestens ein/);
  await fails(as('Kranich', 'invite_check', { p_member: ids.Chef, p_email: 'a@b.de' }), /höhere/); await fails(as('Igel', 'invite_check', { p_member: ids.Kranich, p_email: 'a@b.de' }), /höhere/);
  await fails(as('Igel', 'save_role', { p: { name: 'x', permissions: [] } }), /Berechtigung/); await fails(as('Kranich', 'save_role', { p: { id: admin.id, name: 'x', permissions: [] } }), /Admin-Rolle/);
  const r = await as('Kranich', 'save_role', { p: { name: 'Grillmeister', permissions: ['events.manage', '*', 'quatsch'] } });
  assert.deepEqual((await q('select permissions p from app.roles where id=$1', [r]))[0].p, ['events.manage']);
  assert.equal((await as('Otter', 'app_state')).members[0].email, null);
});
test('Serien ändern, einzelne Absage bleibt', async () => {
  const id = await as('Chef', 'save_series', { p: { kind: 'versammlung', title: 'Stammtisch', weekday: 5, interval_weeks: 2, start_time: '19:00', end_time: '22:00', from_date: '2027-01-08', until_date: '2027-03-01', deadline_days: 1, deadline_time: '18:00' } });
  let l = await q(`select id, series_date::text d from app.events where series_id=$1 order by 2`, [id]); assert.deepEqual(l.map(x => x.d), ['2027-01-08', '2027-01-22', '2027-02-05', '2027-02-19']);
  await as('Chef', 'delete_event', { p_event: l[0].id });
  await as('Chef', 'save_series', { p: { id, kind: 'versammlung', title: 'Stammtisch neu', weekday: 5, interval_weeks: 2, start_time: '20:00', end_time: '00:00', from_date: '2027-01-08', until_date: '2027-02-10', deadline_time: null } });
  l = await q(`select title, cancelled, deadline from app.events where series_id=$1 order by series_date`, [id]);
  assert.deepEqual(l.map(x => [x.title, x.cancelled]), [['Stammtisch', true], ['Stammtisch neu', false], ['Stammtisch neu', false]]); assert.equal(l[1].deadline, null);
});
test('Kalender enthält nur Relevantes', async () => {
  await q('insert into app.member_teams values ($1,$2)', [ids.Marder, II]);
  const tok = async n => (await as(n, 'app_state')).me.calendar_token;
  const a = await as(null, 'calendar_feed', { p_token: await tok('Marder') }), b = await as(null, 'calendar_feed', { p_token: await tok('Dachs') });
  const games = s => (s.replace(/\r\n /g, '').match(/SUMMARY:.*Gomaringen.*/g) || []);
  assert.ok(games(a).length > 5 && games(a).every(x => /Gomaringen II(\s|$)/.test(x))); assert.equal(games(b).length, 0); assert.match(b, /SUMMARY:Training/);
  assert.ok(a.split('\r\n').every(l => Buffer.byteLength(l) <= 75)); assert.match(a, /DTSTART:20270126T190000Z/);
  assert.equal(await as(null, 'calendar_feed', { p_token: '00000000-0000-0000-0000-000000000000' }), null);
});
test('DVOS-Import: Verlegung übernehmen, eigene Änderung behalten, Ergebnis nachtragen', async () => {
  const m = { key: '2026/2027|50|13', date: '2027-01-26', round: 13, home: true, opponent: 'TSV Game Over III', result: '7:3' };
  const get = async () => (await q(`select occurs_on::text d, result r, extract(hour from starts_at at time zone 'Europe/Berlin')::int h from app.events where external_key=$1`, [m.key]))[0];
  await q(`update app.events set starts_at = starts_at - interval '1 hour' where external_key=$1`, [m.key]);
  await as('Chef', 'import_matches', { p_team: II, p_matches: [m] }); assert.deepEqual(await get(), { d: '2027-01-26', r: '7:3', h: 19 });
  await as('Chef', 'import_matches', { p_team: II, p_matches: [{ ...m, date: '2027-02-02', result: null }] }); assert.deepEqual(await get(), { d: '2027-02-02', r: '7:3', h: 20 });
  await fails(as('Otter', 'import_matches', { p_team: II, p_matches: [] }), /Berechtigung/);
});
