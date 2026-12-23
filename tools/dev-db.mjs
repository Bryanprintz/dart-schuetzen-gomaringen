// Lokale Test-Datenbank (Postgres im Arbeitsspeicher) mit den echten SQL-Dateien
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
export async function createDb({ members = true } = {}) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to public;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, password text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims', true),'')::json->>'sub','')::uuid $$;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  for (const f of ['supabase/01_schema.sql', 'supabase/02_functions.sql', 'supabase/03_seed.sql']) await db.exec(read(f));
  if (members) await db.exec(fs.existsSync(new URL('../privat/mitglieder.sql', import.meta.url)) ? read('privat/mitglieder.sql') : '');
  return db;
}
const types = new Map();
// Ruft eine Funktion so auf wie die Supabase-API: mit Rolle und Login
export async function rpc(db, fn, args = {}, { user = null, role = user ? 'authenticated' : 'anon' } = {}) {
  if (!types.has(fn)) {
    const r = await db.query(`select p.proargnames n, array(select format_type(t, null) from unnest(p.proargtypes) with ordinality u(t, o) order by o) t
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [fn]);
    if (!r.rows[0]) throw new Error('Funktion fehlt: ' + fn);
    types.set(fn, Object.fromEntries((r.rows[0].n || []).slice(0, r.rows[0].t.length).map((n, i) => [n, r.rows[0].t[i]])));
  }
  const t = types.get(fn), keys = Object.keys(args);
  const expr = keys.map(k => { if (!t[k]) throw new Error(`Unbekanntes Argument ${fn}.${k}`);
    return `${k} => ` + (t[k] === 'jsonb' ? `($1::jsonb)->'${k}'` : t[k].endsWith('[]') ? `array(select jsonb_array_elements_text(($1::jsonb)->'${k}'))::${t[k]}` : `(($1::jsonb)->>'${k}')::${t[k]}`); });
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [user ? JSON.stringify({ sub: user }) : '']);
    await tx.exec(`set local role ${role}`);
    const r = await tx.query(`select public.${fn}(${expr.join(', ')}) as r`, keys.length ? [JSON.stringify(args)] : []);
    return r.rows[0]?.r ?? null;
  });
}
