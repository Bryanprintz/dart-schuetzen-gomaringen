import test from 'node:test'; import assert from 'node:assert/strict'; import { setup } from './helpers.mjs';
const T = await setup(); const { ids, as, at, slot, fails, play, q } = T;
const go = async (c, o) => as(c, 'challenge', { p_opponent: ids[o] });
const ans = (who, id, a) => as(who, 'answer_challenge', { p_id: id, p_answer: a });
const reset = async () => { await q('delete from app.challenges'); await q('delete from app.yellows');
  await q('update app.board b set slot = x.o from unnest($1::uuid[]) with ordinality x(id, o) where b.member_id = x.id', [Object.values(ids).slice(0, 15)]); };

test('§ 1 wer darf wen fordern', async () => {
  const may = async a => (await q(`select array_agg(b order by b) r from generate_series(1,26) b where app.may_challenge($1, b)`, [a]))[0].r;
  assert.equal(await may(1), null); assert.deepEqual(await may(2), [1]); assert.deepEqual(await may(3), [1, 2]);
  assert.deepEqual(await may(4), [2, 3]); assert.deepEqual(await may(5), [3, 4]); assert.deepEqual(await may(6), [4, 5]);
  assert.deepEqual(await may(7), [4, 5, 6]); assert.deepEqual(await may(15), [11, 12, 13, 14]);
  assert.deepEqual(await may(16), [11, 12, 13, 14, 15]); assert.deepEqual(await may(20), [15, 16, 17, 18, 19]);
  for (let a = 1; a <= 40; a++) for (const b of await may(a) ?? []) assert.ok(b < a, `${a} fordert ${b}`);
  assert.deepEqual(await may(22), [17, 18, 19, 20, 21]); assert.deepEqual(await may(23), [18, 19, 20, 21, 22]);
});
test('Sieg des Herausforderers tauscht, Revanche am selben Tag', async () => {
  await at('2027-01-04 20:00'); // Montag, Training
  await fails(go('Elster', 'Luchs'), /§ 1/);
  const c = await go('Dachs', 'Igel');
  await fails(go('Fuchs', 'Igel'), /schon eine offene/); await fails(go('Dachs', 'Kranich'), /Du hast schon/);
  await fails(ans('Kranich', c, 'annehmen'), /Berechtigung/);
  await ans('Igel', c, 'annehmen');
  await fails(as('Dachs', 'report_result', { p_id: c, p_c: 3, p_o: 3 }), /Best of 5/);
  await as('Dachs', 'report_result', { p_id: c, p_c: 3, p_o: 1 });
  await fails(as('Dachs', 'confirm_result', { p_id: c, p_ok: true }), /Berechtigung/);
  await as('Igel', 'confirm_result', { p_id: c, p_ok: false }); assert.equal(await slot('Dachs'), 5);
  await play(c, 'Dachs', 'Igel', 3, 1);
  assert.equal(await slot('Dachs'), 4); assert.equal(await slot('Igel'), 5);
  const r = await go('Igel', 'Dachs');
  assert.equal((await q('select kind from app.challenges where id=$1', [r]))[0].kind, 'revanche');
  assert.equal(await ans('Dachs', r, 'ablehnen'), 'abgelehnt');
  await at('2027-01-04 21:00'); const r2 = await go('Igel', 'Dachs'); await ans('Dachs', r2, 'annehmen'); await play(r2, 'Igel', 'Dachs', 3, 2);
  assert.equal(await slot('Igel'), 4);
});
test('Auch wer als Herausforderer verliert, darf Revanche fordern', async () => {
  await reset(); await at('2027-01-04 20:00');
  const c = await go('Dachs', 'Igel'); await ans('Igel', c, 'annehmen'); await play(c, 'Dachs', 'Igel', 0, 3);
  const r = await go('Dachs', 'Igel'); assert.equal((await q('select kind from app.challenges where id=$1', [r]))[0].kind, 'revanche');
});
test('§ 5/6 Gelb, Sperre, Nachholspiel erst beim nächsten Training', async () => {
  await reset(); await at('2027-01-04 20:00');
  const c = await go('Dachs', 'Igel'); assert.equal(await ans('Igel', c, 'ablehnen'), 'gelb');
  await fails(go('Fuchs', 'Igel'), /Gelb/); await fails(go('Dachs', 'Igel'), /Nachholspiel/);
  const y = (await q('select id from app.yellows where resolved_at is null'))[0].id;
  await fails(as('Dachs', 'start_makeup', { p_yellow: y }), /nächsten/);
  await go('Igel', 'Kranich').then(id => as('Igel', 'withdraw_challenge', { p_id: id })); // Markierter darf selbst fordern
  await at('2027-01-06 20:00'); await fails(as('Dachs', 'start_makeup', { p_yellow: y }), /nächsten/); // Mittwoch, kein Training
  await at('2027-01-11 20:00'); await fails(as('Biber', 'start_makeup', { p_yellow: y }), /Berechtigung/);
  await go('Dachs', 'Kranich'); // andere offene Forderung zählt nicht mit
  const n = await as('Dachs', 'start_makeup', { p_yellow: y });
  await as('Dachs', 'report_result', { p_id: n, p_c: null, p_o: null, p_walkover: ids.Dachs });
  await as('Leiter', 'confirm_result', { p_id: n, p_ok: true });
  assert.equal(await slot('Dachs'), 4); assert.equal(await slot('Igel'), 5);
  assert.equal((await q('select 1 from app.yellows where resolved_at is null')).length, 0);
});
test('§ 5 kein Gelb: 23:30, nach Mitternacht, Spieltag, kein Training, zwei Spiele', async () => {
  const decline = async (t, a = 'Dachs', b = 'Igel') => { await at(t); return ans(b, await go(a, b), 'ablehnen'); };
  await reset(); assert.equal(await decline('2027-01-11 23:29'), 'gelb');
  await reset(); assert.equal(await decline('2027-01-11 23:30'), 'abgelehnt');
  await reset(); assert.equal(await decline('2027-01-12 00:30'), 'abgelehnt');
  await reset(); assert.equal(await decline('2027-01-26 20:30'), 'abgelehnt'); // Dienstag mit Ligaspiel
  await reset(); assert.equal(await decline('2027-01-13 20:30'), 'abgelehnt'); // Mittwoch
  await reset(); assert.equal(await decline('2027-01-11 15:00'), 'abgelehnt'); // vor dem Training
  await reset(); assert.equal(await decline('2027-01-12 20:30'), 'gelb');      // freier Dienstag
  await reset(); await at('2027-01-11 20:00');
  for (const g of ['Dachs', 'Fuchs']) { const c = await go(g, 'Igel'); await ans('Igel', c, 'annehmen'); await play(c, g, 'Igel', 1, 3); }
  assert.equal(await ans('Igel', await go('Adler', 'Igel'), 'ablehnen'), 'abgelehnt');
});
test('Offene Forderung verfällt am nächsten Vereinsabend', async () => {
  await reset(); await at('2027-01-11 21:00'); const c = await go('Dachs', 'Igel');
  await at('2027-01-12 12:00'); await as('Dachs', 'app_state');
  assert.equal((await q('select status from app.challenges where id=$1', [c]))[0].status, 'verfallen');
});
test('Niemand fordert nach hinten, auch nicht zur Revanche', async () => {
  await reset(); await at('2027-01-11 21:00');
  for (const [a, b] of [['Luchs', 'Biber'], ['Luchs', 'Kranich'], ['Biber', 'Kranich'], ['Igel', 'Dachs']]) await fails(go(a, b), /hinter dir/);
  const c = await go('Kranich', 'Luchs'); await ans('Luchs', c, 'annehmen'); await play(c, 'Kranich', 'Luchs', 3, 0);
  assert.equal(await slot('Kranich'), 1); await fails(go('Kranich', 'Luchs'), /hinter dir/);
  const r = await go('Luchs', 'Kranich'); assert.equal((await q('select kind from app.challenges where id=$1', [r]))[0].kind, 'revanche');
});
test('Nachholspiel geht auch, wenn der Fordernde inzwischen vorne steht', async () => {
  await reset(); await at('2027-01-04 20:00'); assert.equal(await ans('Igel', await go('Dachs', 'Igel'), 'ablehnen'), 'gelb');
  await q('select app.swap($1,$2)', [ids.Dachs, ids.Igel]); await at('2027-01-11 20:00');
  const n = await as('Dachs', 'start_makeup', { p_yellow: (await q('select id from app.yellows where resolved_at is null'))[0].id });
  await play(n, 'Dachs', 'Igel', 3, 0); assert.equal(await slot('Dachs'), 4); assert.equal(await slot('Igel'), 5);
  await q('delete from app.challenges');
});
test('Ranglistenleitung: hinzufügen, Lücken, entfernen', async () => {
  await reset(); await fails(as('Luchs', 'board_admin', { p_action: 'add', p_member: ids.Neu }), /Berechtigung/);
  await as('Leiter', 'board_admin', { p_action: 'add', p_member: ids.Neu }); assert.equal(await slot('Neu'), 24);
  await as('Leiter', 'board_admin', { p_action: 'remove', p_member: ids.Uhu }); assert.equal(await slot('Falke'), 20); assert.equal(await slot('Neu'), 23);
  await as('Leiter', 'board_admin', { p_action: 'compact' }); assert.equal(await slot('Neu'), 17);
  await as('Leiter', 'board_admin', { p_action: 'place', p_member: ids.Neu, p_slot: 1 }); assert.equal(await slot('Luchs'), 17);
});
