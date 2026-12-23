import test from 'node:test'; import assert from 'node:assert/strict'; import { setup } from './helpers.mjs';
const { ids, as, at, slot, q } = await setup();
const close = async (d, absent) => { const e = (await q(`select id from app.v_events where kind='training' and occurs_on=$1`, [d]))[0];
  const all = Object.entries(ids).filter(([n]) => !absent.includes(n)).map(([, i]) => i);
  await as('Chef', 'set_attendance', { p_event: e.id, p_present: all }); };
test('§ 7 drei Wochen gefehlt', async () => {
  await at('2026-12-28 12:00'); await as('Chef', 'app_state');
  const tr = (await q(`select occurs_on::text d from app.v_events where kind='training' and occurs_on < '2027-01-18' order by 1`)).map(x => x.d);
  assert.deepEqual(tr, ['2026-12-28', '2026-12-29', '2027-01-04', '2027-01-05', '2027-01-11', '2027-01-12']);
  await at('2027-01-12 21:00');
  for (const d of tr.slice(0, 5)) await close(d, d === '2027-01-05' ? ['Biber', 'Kranich'] : ['Biber', 'Kranich', 'Igel']);
  await at('2027-01-18 09:00'); await as('Chef', 'app_state');
  assert.equal(await slot('Biber'), 2, 'fehlender Eintrag darf niemanden abwerten');
  await close('2027-01-12', ['Biber', 'Kranich', 'Igel']);
  assert.equal(await slot('Igel'), 2); assert.equal(await slot('Biber'), 20); assert.equal(await slot('Kranich'), 23); assert.equal(await slot('Falke'), 15);
  await as('Chef', 'app_state'); assert.equal(await slot('Biber'), 20, 'kein zweites Abrutschen');
});
