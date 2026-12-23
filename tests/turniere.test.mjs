import test from 'node:test'; import assert from 'node:assert/strict'; import { setup } from './helpers.mjs'; import { rpc } from '../tools/dev-db.mjs'; import { parseRlt } from '../supabase/functions/spielplan/parse.js';
const { db, ids, as, at, fails, q } = await setup(); const svc = (f, a = {}) => rpc(db, f, a, { role: 'service_role' });
const page = r => r.map(x => x.map(y => `<div>${y}</div>`).join('') + `<div>${x[1]}</div><div>Datum: ${x[0]}</div>`).join('');
const L = parseRlt(page([['30.01.2027', '4. DVOS-RLT - Untersulmetingen', '25.01.2027'], ['11.04.2027', '6. DVOS-RLT (BWDV) - Göppingen', '05.04.2027']]));
const ev = () => q(`select * from app.events where kind='turnier' order by occurs_on`), imp = l => svc('svc_import_rlt', { p_list: l });
await at('2027-01-04 12:00');
test('Seite lesen', () => { assert.deepEqual(L.map(x => [x.key, x.place, x.date, x.deadline]), [['rlt|2026/2027|4', 'Untersulmetingen', '2027-01-30', '2027-01-25'], ['rlt|2026/2027|6', 'Göppingen', '2027-04-11', '2027-04-05']]);
  assert.deepEqual(parseRlt('<p>Keine Turniere, Stand 01.01.2027</p>'), []); assert.equal(parseRlt(page([['19.09.2027', '1. DVOS-RLT - X', '14.09.2027']]))[0].key, 'rlt|2027/2028|1'); });
test('Zweimal einlesen ergibt keine Doppelten, nur der Server darf', async () => { assert.equal(await imp(L), 2); await imp(L); await imp([]); assert.equal((await ev()).length, 2); await fails(as('Chef', 'svc_import_rlt', { p_list: L }), /permission denied/); });
test('Anmelden, Kalender ganztägig, Erinnerung', async () => {
  const [e] = await ev(); await as('Dachs', 'set_signup', { p_event: e.id, p_status: 'ja' });
  const t = (await q('select calendar_token c from app.members where id=$1', [ids.Dachs]))[0].c, ics = await as(null, 'calendar_feed', { p_token: t });
  assert.match(ics, /DTSTART;VALUE=DATE:20270130\r\nDTEND;VALUE=DATE:20270131\r\n/); assert.match(ics, /DTSTART:2027\d{4}T\d{6}Z/);
  for (const n of ['Dachs', 'Igel']) await as(n, 'push_subscribe', { p_endpoint: 'https://fcm.googleapis.com/test/' + n, p_p256dh: 'B' + 'a'.repeat(86), p_auth: 'b'.repeat(22) });
  await at('2027-01-25 09:00'); const m = (await svc('svc_push_claim')).filter(x => /Rangliste/.test(x.title)); assert.equal(m.length, 1); assert.match(m[0].endpoint, /Igel/); assert.equal(m[0].body, 'Sa, 30.01. Melde dich auch beim DVOS an. Bitte antworte bis Mo, 25.01., 23:59 Uhr.');
});
test('Verlegung übernimmt Datum und meldet es, Handarbeit bleibt', async () => {
  await imp([{ ...L[0], date: '2027-02-06', deadline: '2027-02-01' }]); let [e] = await ev(); assert.equal(e.occurs_on.toISOString().slice(0, 10), '2027-02-06');
  assert.deepEqual((await svc('svc_push_claim')).filter(x => /^Verlegt/.test(x.title)).map(x => x.body), ['Sa, 06.02., Untersulmetingen', 'Sa, 06.02., Untersulmetingen']);
  await as('Chef', 'save_event', { p: { id: e.id, kind: 'turnier', title: 'Mit Bus', starts: '2027-02-06T09:30', ends: '2027-02-06T20:00', location: 'Halle' } });
  await imp([{ ...L[0], date: '2027-02-06', deadline: '2027-02-01' }]); [e] = await ev(); assert.equal(e.title, 'Mit Bus'); assert.equal(e.starts_at.toISOString(), '2027-02-06T08:30:00.000Z');
  await as('Chef', 'delete_event', { p_event: e.id }); await imp([{ ...L[0], date: '2027-02-06', deadline: '2027-02-01' }]); assert.equal((await ev())[0].cancelled, true, 'gelöscht bleibt gelöscht');
});
