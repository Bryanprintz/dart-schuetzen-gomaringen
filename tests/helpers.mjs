import assert from 'node:assert/strict';
import { createDb, rpc } from '../tools/dev-db.mjs';
const NAMES = ['Luchs','Biber','Kranich','Igel','Dachs','Fuchs','Adler','Hase','Marder','Reh','Elster','Amsel','Wolf','Specht','Otter'];
export async function setup() {
  const db = await createDb({ members: false });
  await db.exec(`create table app.test_clock(t timestamptz); insert into app.test_clock values (now());
    create or replace function app.clock() returns timestamptz language sql stable security definer as $$ select t from app.test_clock $$;`);
  const ids = {}, users = {};
  const add = async (name, slot) => {
    const u = (await db.query(`insert into auth.users(email) values ($1) returning id`, [name.toLowerCase() + '@test.de'])).rows[0].id;
    const m = (await db.query(`insert into app.members(display_name, user_id, email) values ($1,$2,$3) returning id`, [name, u, name.toLowerCase() + '@test.de'])).rows[0].id;
    if (slot) await db.query(`insert into app.board(member_id, slot, since) values ($1,$2,'2026-12-28')`, [m, slot]);
    ids[name] = m; users[name] = u;
  };
  for (let i = 0; i < NAMES.length; i++) await add(NAMES[i], i + 1);
  await add('Uhu', 20); await add('Falke', 23); await add('Neu'); await add('Chef'); await add('Leiter');
  const role = async (who, r, team) => db.query(`insert into app.member_roles(member_id, role_id, team_id) select $1, id, (select id from app.teams where name = $3) from app.roles where name = $2`, [ids[who], r, team ?? null]);
  await role('Chef', 'Admin'); await role('Leiter', 'Ranglistenleitung');
  const at = t => db.query(`update app.test_clock set t = $1::timestamp at time zone 'Europe/Berlin'`, [t]);
  const as = (who, fn, args) => rpc(db, fn, args, who ? { user: users[who] } : {});
  const slot = async n => (await db.query('select slot from app.board where member_id = $1', [ids[n]])).rows[0]?.slot;
  const fails = (p, re) => assert.rejects(p, e => re.test(e.message) || assert.fail('Andere Meldung: ' + e.message));
  const play = async (id, a, b, c, o) => { await as(a, 'report_result', { p_id: id, p_c: c, p_o: o }); await as(b, 'confirm_result', { p_id: id, p_ok: true }); };
  const q = async (s, p) => (await db.query(s, p)).rows;
  const team = async n => (await q('select id from app.teams where name = $1', [n]))[0].id;
  return { db, ids, users, at, as, slot, fails, play, q, role, team };
}
