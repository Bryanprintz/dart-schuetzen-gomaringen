import * as api from './api.js';
import { S, can, anywhere, member, name, team, act, short } from './app.js';
import { esc, fDay, toInput, WD, KIND, icon, toast, sheet, ask, field, check, opts } from './util.js';
import { SLOTS } from './board.js';

const back = `<a class="back" href="#/mehr">${icon('left')}Zurück</a>`;
const PERMS = { 'members.manage': ['Mitglieder verwalten', 'Einladen, bearbeiten, löschen'], 'roles.manage': ['Rollen verwalten', 'Rollen anlegen und vergeben'], 'settings.manage': ['Einstellungen ändern', 'Mannschaften, Fristen, Impressum'],
  'events.manage': ['Termine verwalten', 'Anlegen, ändern, absagen, wiederkehrende Termine'], 'lineup.manage': ['Aufstellung festlegen', 'Bestimmen, wer spielt'], 'attendance.manage': ['An- und Abmeldungen verwalten', 'Auch für andere und nach der Frist, Anwesenheit eintragen'],
  'roster.manage': ['Gemeldete Spieler pflegen', ''], 'brettle.manage': ['Ranglistenleitung', 'Brettle verwalten und bei Streit entscheiden'] };
const roleText = r => { const o = S.roles.find(x => x.id === r.role_id); return esc(o?.name + (r.team_id ? ` ${short(team(r.team_id)).replace('Mannschaft ', '')}` : '')); };
const state = m => !m.active ? ['nein', 'Inaktiv'] : !m.login ? ['', 'Kein Zugang'] : m.pending ? ['vielleicht', 'Eingeladen'] : ['ja', 'Aktiv'];
const teamOpts = p => [...(can(p) ? [['', 'Ganzer Verein']] : []), ...S.teams.filter(t => can(p, t.id)).map(t => [t.id, t.name])];

export const pages = {
  mitglieder() {
    if (!can('members.manage') && !can('roles.manage')) return back;
    return `${back}<div class="head"><h1>Mitglieder</h1>${can('members.manage') ? `<button class="btn main" data-do="editMember">${icon('plus')}Mitglied</button>` : ''}</div>
      ${S.registrations.length ? `<section class="card"><h2>Wartet auf Freischaltung</h2><ul class="list">${S.registrations.map(r => `<li><span class="g"><b>${esc(r.name)}</b><br><small>${esc(r.email)}</small></span><span class="row"><button class="btn main" data-do="approve" data-id="${r.id}">Freischalten</button><button class="btn" data-do="reject" data-id="${r.id}">Ablehnen</button></span></li>`).join('')}</ul></section>` : ''}
      <div class="card"><ul class="list">${S.members.map(m => `<li><span class="g"><b>${esc(m.name)}</b>${m.full_name && m.full_name !== m.name ? ` (${esc(m.full_name)})` : ''}<br><small>${[...m.teams.map(t => esc(short(team(t)))), ...m.roles.map(roleText)].join(', ') || 'Keine Mannschaft'}${m.email ? '<br>' + esc(m.email) : ''}</small></span><span class="pill ${state(m)[0]}">${state(m)[1]}</span>
        <span class="row">${can('members.manage') ? `${m.active ? `<button class="btn" data-do="invite" data-id="${m.id}">${m.login ? 'Neues Passwort' : 'Einladen'}</button>` : ''}<button class="btn" data-do="editMember" data-id="${m.id}">Bearbeiten</button>` : ''}${can('roles.manage') ? `<button class="btn" data-do="memberRoles" data-id="${m.id}">Rollen</button>` : ''}</span></li>`).join('')}</ul></div>`;
  },
  rollen() {
    if (!can('roles.manage')) return back;
    return `${back}<div class="head"><h1>Rollen</h1><button class="btn main" data-do="editRole">${icon('plus')}Rolle</button></div><div class="two">${S.roles.map(r => `<section class="card"><h2>${esc(r.name)}</h2><p><small>${r.team_scoped ? 'Gilt nur für die zugeordnete Mannschaft' : 'Gilt für den ganzen Verein'}</small></p><p>${r.system ? 'Darf alles.' : r.permissions.map(p => PERMS[p]?.[0]).join(', ') || 'Keine Rechte'}</p>
      <p>${S.members.filter(m => m.roles.some(x => x.role_id === r.id)).map(m => esc(m.name)).join(', ') || '<small>Noch niemand</small>'}</p>${r.system ? '' : `<button class="btn" data-do="editRole" data-id="${r.id}">Bearbeiten</button>`}</section>`).join('')}</div>`;
  },
  serien() {
    if (!anywhere('events.manage')) return back;
    const T = S.teams.filter(t => can('events.manage', t.id));
    return `${back}<div class="head"><h1>Wiederkehrende Termine</h1><button class="btn main" data-do="editSeries">${icon('plus')}Serie</button></div>
      <div class="card"><ul class="list">${S.series.map(s => `<li><span class="g"><b>${esc(s.title)}</b><br>${s.interval_weeks > 1 ? `Alle ${s.interval_weeks} Wochen am ${WD[s.weekday]}` : `Jeden ${WD[s.weekday]}`}, ${s.start_time.slice(0, 5)} bis ${s.end_time.slice(0, 5)} Uhr<br><small>${s.deadline_time ? `Anmelden bis ${s.deadline_days ? `${s.deadline_days} ${s.deadline_days > 1 ? 'Tage' : 'Tag'} vorher` : 'am selben Tag'}, ${s.deadline_time.slice(0, 5)} Uhr` : 'Ohne Anmeldefrist'}${s.skip_home_match ? '. Entfällt bei Heimspiel' : ''}</small></span>${can('events.manage', s.team_id) ? `<button class="btn" data-do="editSeries" data-id="${s.id}">Bearbeiten</button>` : ''}</li>`).join('') || '<li>Noch keine.</li>'}</ul></div>
      ${T.length ? `<section><h2>Spielplan vom DVOS</h2><div class="card"><p>Verlegungen, Ergebnisse und Tabelle kommen jede Nacht automatisch. Hier holst du sie sofort. Eigene Änderungen an Uhrzeit oder Ort bleiben erhalten, solange der DVOS das Datum nicht ändert.</p><div class="row">${T.map(t => `<button class="btn" data-do="sync" data-id="${t.id}">${esc(short(t))} abgleichen</button>`).join('')}</div></div></section>` : ''}`;
  },
  einstellungen() {
    if (!can('settings.manage')) return back;
    const s = S.settings;
    return `${back}<h1 style="margin-bottom:16px">Einstellungen</h1><div class="two"><section class="card"><h2>Verein</h2><p>Heimspielort: ${esc(s.home_location)}</p><p>Ligaspiele: ${s.match_time.slice(0, 5)} Uhr, Anmeldefrist ${s.match_deadline_days} ${s.match_deadline_days === 1 ? 'Tag' : 'Tage'} vorher um ${s.match_deadline_time.slice(0, 5)} Uhr</p><p>Brettle: ${s.brettle_public ? 'für alle sichtbar, auch ohne Anmeldung' : 'nur für Mitglieder sichtbar'}</p><p>Letzter Platz nach ${s.absence_weeks} Wochen Abwesenheit</p><p>Impressum: ${s.impressum ? 'hinterlegt' : '<b class="late">fehlt noch</b>'}</p><button class="btn main" data-do="editSettings">Bearbeiten</button></section>
      <section class="card"><h2>Mannschaften</h2><ul class="list">${S.teams.map(t => `<li><span class="g"><b>${esc(t.name)}</b><br><small>${esc(t.league)}</small></span><button class="btn" data-do="editTeam" data-id="${t.id}">Bearbeiten</button></li>`).join('')}</ul><button class="btn" data-do="editTeam">${icon('plus')}Mannschaft</button></section>
      ${can('members.manage') ? '<section class="card"><h2>Datensicherung</h2><p>Speichert alle Vereinsdaten in einer Datei. Mach das am besten einmal im Monat.</p><p><small>Die Datei enthält Namen und E-Mail-Adressen, aber keine Passwörter. Bewahre sie sicher auf und schick sie nicht herum.</small></p><button class="btn main" data-do="backup">Sicherung herunterladen</button></section>' : ''}</div>`;
  },
};

const val = (x, d = '') => esc(x ?? d);
function eventSheet(e) {
  const isNew = !e.id, T = teamOpts('events.manage');
  const d = sheet(isNew ? 'Neuer Termin' : 'Termin bearbeiten', `${field('Art', `<select name="kind">${opts(Object.entries(KIND), e.kind)}</select>`)}${field('Titel', `<input name="title" required value="${val(e.title)}">`)}
    ${field('Für', `<select name="team_id">${opts(T, e.team_id)}</select>`)}
    <div class="g2 dt">${field('Beginn', `<input type="datetime-local" name="starts" required value="${toInput(e.starts_at)}">`)}${field('Ende', `<input type="datetime-local" name="ends" required value="${toInput(e.ends_at)}">`)}</div>
    ${field('Anmelden bis', `<input type="datetime-local" name="deadline" value="${toInput(e.deadline)}">`, 'Leer lassen: Anmeldung bis zum Beginn möglich')}
    ${field('Ort', `<input name="location" value="${val(e.location)}">`)}
    <div data-game><div class="g2">${field('Gegner', `<input name="opponent" value="${val(e.opponent)}">`)}${field('Spielort', `<select name="home">${opts([['true', 'Heimspiel'], ['false', 'Auswärts']], String(e.home ?? true))}</select>`)}</div>${isNew ? '' : field('Ergebnis', `<input name="result" value="${val(e.result)}" placeholder="Heim:Gast, z. B. 6:4">`)}</div>
    ${field('Hinweis', `<textarea name="note">${val(e.note)}</textarea>`)}${isNew ? '' : check('cancelled', '1', 'Abgesagt', e.cancelled)}`,
    f => { const g = f.get('kind') === 'spiel'; return act(api.rpc('save_event', { p: { id: e.id ?? null, kind: f.get('kind'), title: f.get('title'), team_id: f.get('team_id') || null, starts: f.get('starts'), ends: f.get('ends'), deadline: f.get('deadline'), location: f.get('location'), note: f.get('note'), opponent: g ? f.get('opponent') : null, home: g ? f.get('home') === 'true' : null, result: g ? f.get('result') : null, cancelled: !!f.get('cancelled') } }), 'Termin gespeichert'); });
  const k = d.querySelector('[name=kind]'), up = () => { d.querySelector('[data-game]').hidden = k.value !== 'spiel'; }; k.onchange = up; up();
}

export const actions = {
  newEvent: () => eventSheet({ kind: 'versammlung', location: S.settings.home_location }),
  editEvent: d => eventSheet(S.events.find(e => e.id === d.id)),
  cancelEvent: d => { const e = S.events.find(x => x.id === d.id), soft = e.series_id || ['spiel', 'turnier'].includes(e.kind);
    ask(soft ? 'Termin absagen?' : 'Termin löschen?', `${e.title}, ${fDay(e.starts_at)}`, soft ? 'Absagen' : 'Löschen', async () => {
      if (soft) await act(api.rpc('save_event', { p: { ...e, starts: toInput(e.starts_at), ends: toInput(e.ends_at), deadline: toInput(e.deadline), cancelled: true } }), 'Termin abgesagt');
      else { await act(api.rpc('delete_event', { p_event: d.id }), 'Termin gelöscht'); location.hash = '#/termine'; } }); },
  editSeries: d => {
    const s = S.series.find(x => x.id === d.id) || { kind: 'training', title: '', weekday: 1, interval_weeks: 1, start_time: '19:30', end_time: '22:00', location: S.settings.home_location, from_date: S.club_day, deadline_days: 0, deadline_time: '10:00' };
    const x = sheet(s.id ? 'Serie bearbeiten' : 'Neuer wiederkehrender Termin', `${field('Art', `<select name="kind">${opts(Object.entries(KIND).filter(([k]) => !['spiel', 'turnier'].includes(k)), s.kind)}</select>`)}${field('Titel', `<input name="title" required value="${val(s.title)}">`)}${field('Für', `<select name="team_id">${opts(teamOpts('events.manage'), s.team_id)}</select>`)}
      <div class="g2">${field('Wochentag', `<select name="weekday">${opts(WD.map((w, i) => [i, w]).slice(1), s.weekday)}</select>`)}${field('Rhythmus', `<select name="interval_weeks">${opts([1, 2, 3, 4].map(n => [n, n === 1 ? 'Jede Woche' : `Alle ${n} Wochen`]), s.interval_weeks)}</select>`)}
      ${field('Beginn', `<input type="time" name="start_time" required value="${s.start_time.slice(0, 5)}">`)}${field('Ende', `<input type="time" name="end_time" required value="${s.end_time.slice(0, 5)}">`)}
      ${field('Ab', `<input type="date" name="from_date" required value="${val(s.from_date)}">`)}${field('Bis', `<input type="date" name="until_date" value="${val(s.until_date)}">`, 'Leer: ohne Ende')}
      ${field('Anmeldefrist', `<select name="deadline_days">${opts([[0, 'Am selben Tag'], [1, 'Am Vortag'], ...[2, 3, 4, 5, 6, 7, 14].map(n => [n, `${n} Tage vorher`])], s.deadline_days)}</select>`)}${field('Uhrzeit der Frist', `<input type="time" name="deadline_time" value="${val(s.deadline_time?.slice(0, 5))}">`, 'Leer: keine Frist')}</div>
      ${field('Ort', `<input name="location" value="${val(s.location)}">`)}${field('Hinweis', `<textarea name="note">${val(s.note)}</textarea>`)}${check('skip_home_match', '1', 'Entfällt, wenn eine Mannschaft an dem Tag ein Heimspiel hat', s.skip_home_match)}${s.id ? '<p><small>Änderungen gelten für alle künftigen Termine der Serie. Einzeln bearbeitete Termine bleiben, wie sie sind.</small></p>' : ''}`,
      f => { const p = Object.fromEntries(f); return act(api.rpc('save_series', { p: { ...p, id: s.id ?? null, team_id: p.team_id || null, skip_home_match: !!p.skip_home_match } }), 'Serie gespeichert'); }, { extra: s.id ? '<button type="button" class="btn red" data-end>Serie beenden</button>' : '' });
    const e = x.querySelector('[data-end]'); if (e) e.onclick = () => ask('Serie beenden?', `Alle künftigen Termine von „${s.title}“ werden mit ihren Anmeldungen gelöscht.`, 'Beenden', () => act(api.rpc('end_series', { p_series: s.id }), 'Serie beendet'));
  },
  sync: async d => { const r = await api.fn('spielplan', { team_id: d.id }); await act(Promise.resolve(), `${r.count} Spiele abgeglichen`); },

  backup: async () => { const b = await api.rpc('export_data'), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' })); a.download = `dart-schuetzen-sicherung-${S.club_day}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Sicherung gespeichert'); },

  approve: d => {
    const r = S.registrations.find(x => x.id === d.id), low = s => (s || '').trim().toLowerCase(), free = S.members.filter(m => m.active && !m.login);
    const hit = free.find(m => low(m.email) === r.email) || free.find(m => [low(m.name), low(m.full_name)].includes(low(r.name)));
    sheet(`${r.name} freischalten`, `<p>${esc(r.email)}</p>${field('Zu welchem Spieler gehört das Konto?', `<select name="member">${opts([['', 'Neuen Spieler anlegen'], ...free.map(m => [m.id, m.name + (m.full_name ? ` (${m.full_name})` : '')])], hit?.id)}</select>`, 'Zur Auswahl stehen alle Mitglieder ohne Zugang')}
      <div data-new>${field('Name in der App', `<input name="name" maxlength="40" value="${esc(r.name)}">`, 'So steht er auch auf dem Brettle')}${S.teams.map(t => check('teams', t.id, esc(t.name))).join('')}</div>
      <p><small>Prüfe kurz, ob die E-Mail-Adresse wirklich zu der Person gehört. Mit der Freischaltung sieht sie alle Vereinsdaten.</small></p>`,
      async f => { const x = await act(api.fn('konto', { action: 'freischalten', id: r.id, member_id: f.get('member') || null, name: f.get('name'), teams: f.getAll('teams') })); toast(x.mailed ? 'Freigeschaltet, E-Mail ist unterwegs' : 'Freigeschaltet. Die E-Mail ging nicht raus, sag bitte selbst Bescheid.'); }, { ok: 'Freischalten' });
    const sel = document.querySelector('#sheet [name=member]'), box = document.querySelector('#sheet [data-new]'), upd = () => { box.hidden = !!sel.value; }; sel.onchange = upd; upd();
  },
  reject: d => { const r = S.registrations.find(x => x.id === d.id); ask('Registrierung ablehnen?', `Das Konto von ${r.name} (${r.email}) wird gelöscht.`, 'Ablehnen', () => act(api.fn('konto', { action: 'ablehnen', id: r.id }), 'Registrierung gelöscht')); },
  editMember: d => {
    const m = S.members.find(x => x.id === d.id) || { name: '', full_name: '', teams: [], active: true };
    const x = sheet(m.id ? 'Mitglied bearbeiten' : 'Neues Mitglied', `${field('Name in der App', `<input name="name" maxlength="40" required value="${val(m.name)}">`, 'Steht so auch auf dem Brettle-Schild')}${field('Vor- und Nachname', `<input name="full_name" value="${val(m.full_name)}">`)}<b>Mannschaft</b>${S.teams.map(t => check('teams', t.id, esc(t.name), m.teams.includes(t.id))).join('')}
      ${m.id ? check('active', '1', 'Aktiv', m.active, 'Inaktive können sich nicht anmelden und werden vom Brettle genommen') : field('E-Mail', '<input type="email" name="email">', 'Optional: Lädt das Mitglied direkt ein')}`,
      async f => { const id = await act(api.rpc('save_member', { p: { id: m.id ?? null, name: f.get('name'), full_name: f.get('full_name'), teams: f.getAll('teams'), active: m.id ? !!f.get('active') : true } }), 'Gespeichert'); if (f.get('email')) { await invite(id, f.get('email')); return false; } },
      { extra: m.id && m.id !== S.me.id ? '<button type="button" class="btn red" data-end>Löschen</button>' : '' });
    const e = x.querySelector('[data-end]'); if (e) e.onclick = () => ask('Mitglied endgültig löschen?', `${m.name} wird mit Zugang, Anmeldungen und Brettle-Spielen gelöscht. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', () => act(api.fn('konto', { action: 'loeschen', member_id: m.id }), 'Mitglied gelöscht'));
  },
  invite: d => { const m = member(d.id); sheet(m.login ? 'Neues Passwort schicken' : `${m.name} einladen`, `${field('E-Mail', `<input type="email" name="email" required value="${val(m.email)}">`)}<p>${m.login ? 'Das bisherige Passwort gilt danach nicht mehr.' : 'Das Mitglied bekommt eine E-Mail mit einem generierten Passwort und legt bei der ersten Anmeldung ein eigenes fest.'}</p>`, async f => { await invite(d.id, f.get('email')); return false; }, { ok: 'Senden' }); },
  memberRoles: d => {
    const m = member(d.id), has = (r, t) => m.roles.some(x => x.role_id === r && x.team_id === t);
    sheet(`Rollen von ${m.name}`, S.roles.map(r => r.team_scoped ? S.teams.map(t => check('r', `${r.id}|${t.id}`, `${esc(r.name)}, ${esc(short(t))}`, has(r.id, t.id))).join('') : check('r', `${r.id}|`, esc(r.name), has(r.id, null))).join(''),
      f => act(api.rpc('set_member_roles', { p_member: d.id, p_roles: f.getAll('r').map(x => ({ role_id: x.split('|')[0], team_id: x.split('|')[1] || null })) }), 'Rollen gespeichert'));
  },
  editRole: d => {
    const r = S.roles.find(x => x.id === d.id) || { name: '', permissions: [] };
    const x = sheet(r.id ? 'Rolle bearbeiten' : 'Neue Rolle', `${field('Name', `<input name="name" required value="${val(r.name)}">`)}${check('team_scoped', '1', 'Gilt für eine Mannschaft', r.team_scoped, 'Die Rechte gelten dann nur für die Mannschaft, die du beim Vergeben auswählst. Mitglieder, Rollen, Einstellungen und Brettle sind immer vereinsweit.')}<b>Berechtigungen</b>${Object.entries(PERMS).map(([k, [l, h]]) => check('p', k, l, r.permissions.includes(k), h)).join('')}`,
      f => act(api.rpc('save_role', { p: { id: r.id ?? null, name: f.get('name'), team_scoped: !!f.get('team_scoped'), permissions: f.getAll('p') } }), 'Rolle gespeichert'), { extra: r.id ? '<button type="button" class="btn red" data-end>Löschen</button>' : '' });
    const e = x.querySelector('[data-end]'); if (e) e.onclick = () => ask('Rolle löschen?', `„${r.name}“ wird allen Mitgliedern entzogen.`, 'Löschen', () => act(api.rpc('delete_role', { p_role: r.id }), 'Rolle gelöscht'));
  },
  editSettings: () => { const s = S.settings; sheet('Einstellungen', `${field('Heimspielort', `<input name="home_location" value="${val(s.home_location)}">`)}<div class="g2">${field('Anwurf Ligaspiele', `<input type="time" name="match_time" required value="${s.match_time.slice(0, 5)}">`)}${field('Frist (Tage vorher)', `<input type="number" min="0" max="14" required name="match_deadline_days" value="${s.match_deadline_days}">`)}${field('Frist (Uhrzeit)', `<input type="time" name="match_deadline_time" required value="${s.match_deadline_time.slice(0, 5)}">`)}${field('Wochen bis letzter Platz', `<input type="number" min="1" max="26" required name="absence_weeks" value="${s.absence_weeks}">`)}</div><p><small>Anwurf und Frist gelten für neu importierte oder verlegte Spiele.</small></p>${check('brettle_public', '1', 'Brettle ohne Anmeldung sichtbar', s.brettle_public)}${field('Impressum und Datenschutz', `<textarea name="impressum" rows="8">${val(s.impressum)}</textarea>`, 'Öffentlich sichtbar')}`,
    f => act(api.rpc('save_settings', { p: { ...Object.fromEntries(f), brettle_public: !!f.get('brettle_public') } }), 'Gespeichert')); },
  editTeam: d => { const t = S.teams.find(x => x.id === d.id) || {}; sheet(t.id ? 'Mannschaft bearbeiten' : 'Neue Mannschaft', `${field('Name', `<input name="name" required value="${val(t.name)}">`, 'Genau wie beim DVOS, sonst findet der Abgleich keine Spiele')}${field('Liga', `<input name="league" value="${val(t.league)}">`)}${field('Link zur DVOS-Liga', `<input type="url" name="league_url" value="${val(t.league_url)}" placeholder="https://www.dvos.de/liga.php?a_liga=50&p=1">`, 'Zur neuen Saison hier den neuen Link eintragen')}`, f => act(api.rpc('save_team', { p: { ...Object.fromEntries(f), id: t.id ?? null } }), 'Gespeichert')); },
  roster: d => { const r = S.roster.find(x => x.id === d.id) || {}; const x = sheet(r.id ? 'Gemeldeten Spieler ändern' : 'Spieler ergänzen', `${field('Name laut Meldung', `<input name="name" required value="${val(r.name)}">`)}${field('Mitglied in der App', `<select name="member_id">${opts([['', 'Nicht verknüpft'], ...S.members.map(m => [m.id, m.name])], r.member_id)}</select>`)}`,
    f => act(api.rpc('save_roster', { p_team: d.team, p: { id: r.id ?? null, name: f.get('name'), member_id: f.get('member_id') } }), 'Gespeichert'), { extra: r.id ? '<button type="button" class="btn red" data-end>Entfernen</button>' : '' });
    const e = x.querySelector('[data-end]'); if (e) e.onclick = () => ask('Spieler entfernen?', `${r.name} steht dann nicht mehr auf der Meldeliste.`, 'Entfernen', () => act(api.rpc('delete_roster', { p_id: r.id }), 'Entfernt')); },

  boardAdmin: () => {
    const on = S.board.map(b => [b.member_id, `${b.slot}. ${member(b.member_id).name}`]), off = S.members.filter(m => m.active && !S.board.some(b => b.member_id === m.id)).map(m => [m.id, m.name]);
    const d = sheet('Brettle verwalten', `${field('Was möchtest du tun?', `<select name="a">${opts([['add', 'Mitglied aufhängen (letzter Platz)'], ['place', 'Auf einen Platz setzen'], ['remove', 'Vom Brettle nehmen'], ['challenge', 'Forderung für andere eintragen'], ['clear_yellow', 'Gelbe Markierung entfernen'], ['compact', 'Lücken schließen']])}</select>`)}
      <div data-f="add">${field('Mitglied', `<select name="add">${opts(off)}</select>`)}</div><div data-f="place remove">${field('Schild', `<select name="on">${opts(on)}</select>`)}</div>
      <div data-f="place">${field('Neuer Platz', `<input type="number" name="slot" min="1" max="${SLOTS}" value="1">`, 'Ist der Platz belegt, tauschen beide')}</div>
      <div data-f="challenge">${field('Fordert', `<select name="c">${opts(on)}</select>`)}${field('Wird gefordert', `<select name="o">${opts(on)}</select>`)}</div>
      <div data-f="clear_yellow">${field('Schild', `<select name="y">${opts(S.yellows.map(y => [y.member_id, member(y.member_id).name]))}</select>`)}</div><div data-f="compact"><p>Alle Schilder rücken auf, sodass keine leeren Haken dazwischen bleiben. Dadurch kann sich ändern, wer wen fordern darf.</p></div>`,
      f => { const a = f.get('a'), who = { add: 'add', place: 'on', remove: 'on', clear_yellow: 'y' }[a];
        if (a === 'challenge') return act(api.rpc('challenge', { p_opponent: f.get('o'), p_challenger: f.get('c') }), 'Forderung eingetragen');
        if (who && !f.get(who)) throw new Error('Hier gibt es niemanden zur Auswahl.');
        return act(api.rpc('board_admin', { p_action: a, p_member: who ? f.get(who) : null, p_slot: a === 'place' ? +f.get('slot') : null }), 'Brettle geändert'); }, { ok: 'Ausführen' });
    const s = d.querySelector('[name=a]'), up = () => d.querySelectorAll('[data-f]').forEach(x => { x.hidden = !x.dataset.f.split(' ').includes(s.value); }); s.onchange = up; up();
  },
};
async function invite(id, email) {
  const r = await api.fn('konto', { action: 'einladen', member_id: id, email });
  await act(Promise.resolve());
  if (r.mailed) { document.getElementById('sheet').close(); toast('E-Mail ist unterwegs'); }
  else sheet('Zugang erstellt', `<p class="note">Die E-Mail konnte nicht verschickt werden. Gib das Passwort bitte selbst weiter. Es wird nur jetzt angezeigt.</p><p>${esc(email)}</p><p class="pw">${esc(r.password)}</p>`);
}
