import * as api from './api.js';
import { esc, fTime, fDay, fLong, fMonth, fWd, fD, fMon, fStamp, allDay, KIND, icon, toast, sheet, ask, field, check, opts } from './util.js';
import { boardSvg, SLOTS } from './board.js';
import { rules } from './regeln.js';
import * as admin from './admin.js';
import * as push from './push.js';

export let S = null;          // Vereinsdaten nach der Anmeldung
let waiting = null;           // registriert, aber noch nicht freigeschaltet
let regSent = '';
let pub = null;               // öffentliches Brettle
let pushOn = false;           // Nachrichten auf diesem Gerät
let filter = 'alle', past = false, installEvent = null, shown = '';
const main = document.getElementById('main'), nav = document.getElementById('nav');

// --- Daten ----------------------------------------------------------------
export const can = (p, team = null) => S.perms.some(x => x.p.includes(p) && (x.team === null || x.team === team));
export const anywhere = p => S.perms.some(x => x.p.includes(p));
export const member = id => S.members.find(m => m.id === id) || { id, name: 'Unbekannt', teams: [], roles: [] };
export const name = id => esc(member(id).name);
export const team = id => S.teams.find(t => t.id === id);
const myTeams = () => member(S.me.id).teams;
const mine = e => !e.team_id || myTeams().includes(e.team_id) || e.lineup.includes(S.me.id) || e.signups[S.me.id]?.s === 'ja';
const locked = e => e.cancelled || Date.now() > new Date(e.deadline || e.starts_at) && !can('attendance.manage', e.team_id);
const over = e => Date.now() > new Date(e.ends_at);
const active = () => S.members.filter(m => m.active);
const slotOf = id => S.board.find(b => b.member_id === id)?.slot;

let last = '';
export async function load(force = true) {
  if (!api.loggedIn()) { S = waiting = null; pub ??= await api.rpc('public_board'); return render(); }
  let s;
  try { s = await api.rpc('app_state'); }
  catch (e) { if (api.loggedIn()) throw e; toast(e.message, true); return load(); }  // abgelaufen: zur Anmeldung
  if (!s?.me && s?.waiting) { S = null; waiting = s.waiting; pub ??= await api.rpc('public_board'); return render(); }
  if (waiting && s?.me) history.replaceState(null, "", "#/start");  // gerade freigeschaltet
  waiting = null;
  if (!s?.me) { await api.logout(); S = null; toast('Für dieses Konto gibt es kein aktives Mitglied.', true); return load(); }
  const key = JSON.stringify({ ...s, now: 0 });
  push.refresh().catch(() => {});
  S = s;
  if (force || key !== last) { last = key; render(); }
}
// Aktion ausführen, neu laden, Fehler zeigen
export async function act(p, msg) { const r = await p; push.kick(); await load(); if (msg) toast(msg); return r; }

// --- Bausteine --------------------------------------------------------------
const status = { ja: 'Dabei', vielleicht: 'Vielleicht', nein: 'Nicht dabei' };
const deadline = e => !e.deadline || over(e) ? '' : Date.now() > new Date(e.deadline) ? '<span class="late">Anmeldung geschlossen</span>' : `<span>${icon('clock')}Anmelden bis ${fDay(e.deadline)}, ${fTime(e.deadline)} Uhr</span>`;
const count = e => Object.values(e.signups).filter(x => x.s === 'ja').length;
function buttons(e) {
  const my = e.signups[S.me.id]?.s;
  if (over(e) || e.cancelled) return '';
  if (locked(e)) return `<p class="meta">${my ? `Deine Antwort: ${status[my]}` : 'Du hast nicht geantwortet.'}</p>`;
  return `<div class="seg" role="group" aria-label="Teilnahme">${['ja', 'vielleicht', 'nein'].map(s => `<button class="${s}" aria-pressed="${my === s}" data-do="signup" data-id="${e.id}" data-s="${s}">${s === 'nein' ? 'Nein' : status[s]}</button>`).join('')}</div>`;
}
const eventCard = e => `<article class="card ev ${e.cancelled ? 'off' : ''}"><a class="d" href="#/termin/${e.id}" tabindex="-1" aria-hidden="true">${fWd(e.starts_at)}<b>${fD(e.starts_at)}</b>${fMon(e.starts_at)}</a><div>
  <h3><a href="#/termin/${e.id}">${esc(e.title)}</a></h3>
  <p class="meta"><span>${icon('clock')}${allDay(e) ? 'Uhrzeit offen' : fTime(e.starts_at) + ' Uhr'}</span><span>${icon('pin')}${esc(e.kind === 'spiel' ? (e.home ? 'Heimspiel' : 'Auswärts') : e.location.split(',')[0] || 'Ort offen')}</span><span>${icon('team')}${count(e)} dabei</span>${e.cancelled ? '' : deadline(e)}</p>
  <div class="row" style="margin-top:6px">${e.cancelled ? '<span class="pill nein">Abgesagt</span>' : ''}${e.result ? `<span class="pill">${esc(e.result)}</span>` : ''}${e.lineup.includes(S.me.id) ? '<span class="pill ja">Du spielst</span>' : ''}</div>${buttons(e)}</div></article>`;

// --- Forderungen ------------------------------------------------------------
function duelCard(c) {
  const me = S.me.id, iC = c.challenger === me, iO = c.opponent === me, part = iC || iO, lead = can('brettle.manage');
  const b = (d, t, cls = '', x = '') => `<button class="btn ${cls}" data-do="${d}" data-id="${c.id}" ${x}>${t}</button>`;
  let txt = '', btn = '';
  if (c.status === 'offen') {
    txt = iC ? `Wartet auf die Antwort von ${name(c.opponent)}.` : c.voluntary ? `Freiwillig: ${esc(c.voluntary)}. Ablehnen gibt kein Gelb.` : 'Eine Ablehnung bringt eine gelbe Markierung (§ 5).';
    if (iO || lead) btn += b('answer', 'Annehmen', 'main', 'data-a="annehmen"') + b('answer', 'Ablehnen', '', 'data-a="ablehnen"') + b('answer', iO ? 'Bin nicht im Vereinsheim' : 'Ist nicht da', '', 'data-a="abwesend"');
    if (iC || lead) btn += b('withdraw', 'Zurückziehen');
  } else if (c.status === 'angenommen') {
    txt = `501 Double Out, Best of 5. ${name(c.challenger)} beginnt.`;
    if (part || lead) btn += b('result', 'Ergebnis eintragen', 'main');
    if (lead) btn += b('withdraw', 'Abbrechen');
  } else {
    txt = `${name(c.reported_by)} hat eingetragen: ${name(c.winner)} gewinnt ${c.walkover ? 'kampflos' : Math.max(c.legs_c, c.legs_o) + ':' + Math.min(c.legs_c, c.legs_o)}.`;
    if ((part && c.reported_by !== me) || lead) btn += b('confirm', 'Stimmt', 'main', 'data-ok="1"') + b('confirm', 'Stimmt nicht');
    else txt += ' Die andere Person muss noch bestätigen.';
  }
  return `<article class="card duel"><small>${{ regulaer: 'Forderung', revanche: 'Revanche', nachhol: 'Nachholspiel' }[c.kind]}</small><h3>${name(c.challenger)} gegen ${name(c.opponent)}</h3><p>${txt}</p><div class="row">${btn}</div></article>`;
}
const openDuels = () => S.challenges.filter(c => ['offen', 'angenommen', 'ergebnis'].includes(c.status));
const yellowCard = y => {
  if (S.challenges.some(c => c.kind === 'nachhol' && ['angenommen', 'ergebnis'].includes(c.status) && c.opponent === y.member_id)) return '';
  const part = [y.member_id, y.by_member].includes(S.me.id) || can('brettle.manage');
  return `<div class="note"><b>Nachholspiel offen:</b> ${name(y.by_member)} gegen ${name(y.member_id)}. Es hat beim nächsten gemeinsamen Training Vorrang.${part && y.ready ? `<div class="row end"><button class="btn main" data-do="makeup" data-id="${y.id}">Nachholspiel starten</button></div>` : ''}</div>`;
};
const needsMe = () => openDuels().filter(c => c.opponent === S.me.id && c.status === 'offen' || c.status === 'ergebnis' && [c.challenger, c.opponent].includes(S.me.id) && c.reported_by !== S.me.id);

// --- Seiten -------------------------------------------------------------------
const back = (to = 'mehr', l = 'Zurück') => `<a class="back" href="#/${to}">${icon('left')}${l}</a>`;
const V = {
  start() {
    const up = S.events.filter(e => !over(e) && mine(e) && !e.cancelled), game = up.find(e => e.kind === 'spiel'), first = up.find(e => e !== game && e.signups[S.me.id]?.s !== 'nein'), rest = up.filter(e => e !== game && e !== first), open = rest.filter(e => !e.signups[S.me.id]?.s && !locked(e)).slice(0, 4);
    const next = rest.filter(e => !open.includes(e) && (e.signups[S.me.id]?.s || locked(e))).slice(0, 4), slot = slotOf(S.me.id), d = openDuels().filter(c => [c.challenger, c.opponent].includes(S.me.id));
    const y = S.yellows.filter(y => [y.member_id, y.by_member].includes(S.me.id));
    return `<div class="head"><h1>Hallo ${name(S.me.id)}</h1>${slot ? `<a class="btn" href="#/brettle">Platz ${slot} am Brettle</a>` : ''}</div>
      <div class="two"><section><h2>Dein nächstes Ligaspiel</h2>${game ? eventCard(game) : `<p class="empty">${myTeams().length ? 'Gerade ist kein Ligaspiel geplant.' : 'Du bist noch keiner Mannschaft zugeordnet. Das kann der Vorstand unter „Mitglieder“ eintragen.'}</p>`}</section>
      <section><h2>Dein nächster Termin</h2>${first ? eventCard(first) : '<p class="empty">Gerade steht nichts an.</p>'}</section></div>
      ${d.map(duelCard).join('')}${y.map(yellowCard).join('')}
      ${S.me.devices || hidePush() ? '' : `<div class="card row"><span style="flex:1 1 220px"><b>Nichts verpassen</b><br><small>Nachricht bei Forderungen, Aufstellung, Absagen und vor der Anmeldefrist</small></span><a class="btn main" href="#/benachrichtigungen">Einschalten</a><button class="btn" data-do="hidePush">Nicht jetzt</button></div>`}
      ${S.registrations.length ? `<div class="card row"><span style="flex:1 1 220px"><b>${S.registrations.length === 1 ? `${esc(S.registrations[0].name)} hat sich registriert` : `${S.registrations.length} neue Registrierungen`}</b><br><small>Wartet auf Freischaltung</small></span><a class="btn main" href="#/mitglieder">Ansehen</a></div>` : ''}
      <div class="two"><section><h2>Deine Antwort fehlt</h2>${open.map(eventCard).join('') || `<p class="empty">${first && !first.signups[S.me.id]?.s && !locked(first) ? 'Sonst ist alles beantwortet.' : 'Alles beantwortet.'}</p>`}</section>
      <section><h2>Weitere Termine</h2>${next.map(eventCard).join('') || '<p class="empty">Noch nichts zugesagt.</p>'}<a class="btn" href="#/termine">Alle Termine</a></section></div>`;
  },
  termine() {
    const f = { alle: () => true, meine: mine, training: e => e.kind === 'training', turnier: e => e.kind === 'turnier', verein: e => ['versammlung', 'sonstiges'].includes(e.kind) };
    const list = S.events.filter(e => over(e) === past).filter(f[filter] || (e => e.team_id === filter)); if (past) list.reverse();
    let m = '';
    return `<div class="head"><h1>Termine</h1>${anywhere('events.manage') ? `<button class="btn main" data-do="newEvent">${icon('plus')}Termin</button>` : ''}</div>
      <div class="chips">${[['alle', 'Alle'], ['meine', 'Meine'], ['training', 'Training'], ...S.teams.map(t => [t.id, short(t)]), ['turnier', 'Turniere'], ['verein', 'Verein']].map(([k, l]) => `<button data-do="filter" data-f="${k}" aria-pressed="${filter === k}">${esc(l)}</button>`).join('')}<button data-do="past" aria-pressed="${past}">Vergangene</button></div>
      ${list.map(e => { const x = fMonth(e.starts_at), h = x === m ? '' : `<h2 class="month">${x}</h2>`; m = x; return h + eventCard(e); }).join('') || '<p class="empty">Keine Termine in dieser Auswahl.</p>'}`;
  },
  termin(id) {
    const e = S.events.find(x => x.id === id);
    if (!e) return back('termine', 'Termine') + '<p class="empty">Diesen Termin gibt es nicht mehr.</p>';
    const by = s => Object.entries(e.signups).filter(([, x]) => x.s === s).map(([m, x]) => `<li><span>${name(m)}</span>${x.c ? `<small>${esc(x.c)}</small>` : ''}</li>`);
    const group = (s, l) => { const x = by(s); return x.length ? `<h3>${l} (${x.length})</h3><ul class="list" style="margin-bottom:14px">${x.join('')}</ul>` : ''; };
    const att = can('attendance.manage', e.team_id), ed = can('events.manage', e.team_id), my = e.signups[S.me.id];
    const none = active().filter(m => !e.signups[m.id]?.s && (e.team_id ? m.teams.includes(e.team_id) : true));
    return `${back('termine', 'Termine')}<div class="head"><h1>${esc(e.title)}</h1></div>
      <div class="two"><div><div class="card">${e.cancelled ? '<span class="pill nein">Abgesagt</span>' : ''}${e.result ? `<p><span class="pill">Ergebnis ${esc(e.result)}</span></p>` : ''}
        <p><b>${fLong(e.starts_at)}</b><br>${allDay(e) ? 'Uhrzeit steht noch nicht fest' : `${fTime(e.starts_at)} bis ${fTime(e.ends_at)} Uhr`}</p>
        <p>${KIND[e.kind]}${e.team_id ? `, ${esc(team(e.team_id)?.name)}` : ''}</p>
        ${e.location ? `<p>${esc(e.location)}<br><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}" target="_blank" rel="noopener">Route anzeigen</a></p>` : ''}
        ${e.note ? `<p class="pre">${esc(e.note)}</p>` : ''}${e.title.startsWith('Ranglistenturnier') && !over(e) ? '<p><a class="btn" href="https://www.dvos.de/meldung_rangliste.php" target="_blank" rel="noopener">Zur Anmeldung beim DVOS</a></p>' : ''}<p class="meta">${deadline(e)}</p>${buttons(e)}
        ${my?.s && !locked(e) && !over(e) ? `<button class="btn" style="margin-top:10px" data-do="comment" data-id="${e.id}">${my.c ? 'Kommentar ändern' : 'Kommentar dazu'}</button>` : ''}</div>
        ${e.kind === 'spiel' ? `<div class="card"><h2>Aufstellung</h2>${e.lineup.length ? `<p class="names" style="margin-top:10px">${e.lineup.map(m => `<span class="pill ja">${name(m)}</span>`).join('')}</p>` : '<p class="empty">Noch nicht festgelegt.</p>'}
          ${can('lineup.manage', e.team_id) ? `<button class="btn main" data-do="lineup" data-id="${e.id}">Aufstellung festlegen</button>` : ''}</div>` : ''}
        ${ed ? `<div class="row"><button class="btn" data-do="editEvent" data-id="${e.id}">Bearbeiten</button>${e.cancelled ? '' : `<button class="btn red" data-do="cancelEvent" data-id="${e.id}">${e.series_id || ['spiel', 'turnier'].includes(e.kind) ? 'Absagen' : 'Löschen'}</button>`}</div>` : ''}</div>
      <div class="card"><h2 style="margin-bottom:12px">Rückmeldungen</h2>${group('ja', 'Dabei') + group('vielleicht', 'Vielleicht') + group('nein', 'Nicht dabei') || '<p class="empty">Noch keine.</p>'}
        ${none.length && !over(e) ? `<h3>Ohne Antwort (${none.length})</h3><p>${none.map(m => esc(m.name)).join(', ')}</p>` : ''}
        ${att ? `<div class="row end">${e.cancelled ? '' : `<button class="btn" data-do="forOther" data-id="${e.id}">Für andere eintragen</button>`}${Date.now() > new Date(e.starts_at) && !e.cancelled ? `<button class="btn ${e.attendance_closed_at ? '' : 'main'}" data-do="attendance" data-id="${e.id}">${e.attendance_closed_at ? 'Anwesenheit ändern' : 'Anwesenheit eintragen'}</button>` : ''}</div>` : ''}
        ${e.attendance_closed_at ? `<p class="meta">Anwesend: ${Object.entries(e.signups).filter(([, x]) => x.p).map(([m]) => name(m)).join(', ') || 'niemand'}</p>` : ''}</div></div>`;
  },
  brettle() {
    if (!S) return `<div class="head"><h1>Brettle</h1><a class="btn main" href="#/start">Anmelden</a></div>${publicBoard()}`;
    const lead = can('brettle.manage'), on = slotOf(S.me.id), Y = new Set(S.yellows.map(y => y.member_id)), d = openDuels();
    const tags = S.board.map(b => ({ slot: b.slot, id: b.member_id, name: member(b.member_id).name, yellow: Y.has(b.member_id), cls: b.member_id === S.me.id ? 'me' : b.check && !b.check.reason ? 'may' : '' }));
    return `<div class="head"><h1>Brettle</h1>${lead ? '<button class="btn" data-do="boardAdmin">Verwalten</button>' : ''}<a class="btn" href="#/regeln">Regeln</a></div>
      ${d.map(duelCard).join('')}${S.yellows.map(yellowCard).join('')}
      <div class="two b"><div><div class="boardwrap">${boardSvg(tags)}</div>
      <p class="key">${on ? '<span><i class="m"></i>Du</span><span><i></i>Kannst du fordern</span>' : ''}<span><i class="y"></i>Gelbe Markierung</span></p>${on ? '' : '<p class="note">Du hängst noch nicht am Brettle. Die Ranglistenleitung kann dich aufnehmen.</p>'}</div>
      <div><section><h2>Rangliste</h2><div class="card"><ol class="list">${tags.map(t => `<li><span class="rank">${t.slot}</span><span class="g"><b>${esc(t.name)}</b></span>${t.yellow ? '<span class="pill gelb">Gelb</span>' : ''}${t.cls === 'may' ? `<button class="btn" data-do="player" data-id="${t.id}">Fordern</button>` : t.cls === 'me' ? '<span class="pill">Du</span>' : ''}</li>`).join('') || '<li>Noch leer.</li>'}</ol></div></section>
      <section><h2>Verlauf</h2><div class="card"><ul class="list">${S.log.slice(0, 15).map(l => `<li><span class="g">${esc(l.text)}<br><small>${fStamp(l.at)} Uhr</small></span></li>`).join('') || '<li>Noch keine Spiele.</li>'}</ul></div></section></div></div>`;
  },
  teams() {
    return `<div class="head"><h1>Mannschaften</h1></div><div class="two">${S.teams.map(t => {
      const r = S.roster.filter(x => x.team_id === t.id), ed = can('roster.manage', t.id);
      const leads = S.members.flatMap(m => m.roles.filter(x => x.team_id === t.id).map(x => `${S.roles.find(o => o.id === x.role_id)?.name}: ${m.name}`));
      const next = S.events.find(e => e.team_id === t.id && e.kind === 'spiel' && !over(e) && !e.cancelled);
      return `<section class="card"><h2>${esc(t.name)}</h2><p>${esc(t.league)}${/^https:\/\//.test(t.league_url) ? `, <a href="${esc(t.league_url)}" target="_blank" rel="noopener">Tabelle beim DVOS</a>` : ''}</p>
        ${leads.length ? `<p>${leads.map(esc).join('<br>')}</p>` : ''}${next ? `<p>Nächstes Spiel: <a href="#/termin/${next.id}">${fDay(next.starts_at)} ${next.home ? 'gegen' : 'bei'} ${esc(next.opponent)}</a></p>` : ''}
        ${t.league_table.length ? `<h3 style="margin-top:16px">Tabelle</h3>${table(t)}` : ''}
        <h3 style="margin-top:16px">Gemeldete Spieler (${r.length})</h3><ul class="list">${r.map(x => `<li><span class="g">${esc(x.name)}${x.member_id && member(x.member_id).name !== x.name ? `<br><small>in der App: ${name(x.member_id)}</small>` : ''}</span>${ed ? `<button class="btn" data-do="roster" data-team="${t.id}" data-id="${x.id}">Ändern</button>` : ''}</li>`).join('') || '<li>Noch niemand eingetragen.</li>'}</ul>
        ${ed ? `<button class="btn main" data-do="roster" data-team="${t.id}">${icon('plus')}Spieler</button>` : ''}</section>`; }).join('')}</div>`;
  },
  mehr() {
    const l = (h, t, s) => `<a href="#/${h}"><span>${t}<small>${s}</small></span>${icon('right')}</a>`;
    const ad = [can('members.manage') || can('roles.manage') ? l('mitglieder', 'Mitglieder', 'Einladen, Mannschaften und Rollen zuordnen') : '', can('roles.manage') ? l('rollen', 'Rollen', 'Berechtigungen festlegen, eigene Rollen anlegen') : '',
      anywhere('events.manage') ? l('serien', 'Wiederkehrende Termine und Spielplan', 'Training, Stammtisch, DVOS-Abgleich') : '', can('settings.manage') ? l('einstellungen', 'Einstellungen', 'Mannschaften, Fristen, Impressum, Datensicherung') : ''].join('');
    return `<div class="head"><h1>Mehr</h1></div><div class="two"><section class="card menu">${l('kalender', 'Termine in deinen Kalender', 'iPhone, Google, Outlook')}${l('benachrichtigungen', 'Benachrichtigungen', S.me.devices ? 'Eingeschaltet' : 'Ausgeschaltet')}${l('app', 'Als App aufs Handy', 'Für iPhone und Android')}${l('profil', 'Passwort ändern', esc(S.me.email))}${l('regeln', 'Brettle-Regeln', 'Das Brett ist Gesetz')}${l('impressum', 'Impressum und Datenschutz', '')}<button data-do="logout"><span>Abmelden</span></button></section>
      ${ad ? `<section><h2>Verwaltung</h2><div class="card menu">${ad}</div></section>` : ''}</div>`;
  },
  regeln: () => `${back('brettle', 'Brettle')}<div class="card rules" style="max-width:720px"><h1>Das Brett ist Gesetz.</h1>${rules(S?.settings.absence_weeks ?? 3)}</div>`,
  impressum: () => `${back(S ? 'mehr' : 'start')}<div class="card" style="max-width:720px"><h1 style="margin-bottom:14px">Impressum und Datenschutz</h1><div class="pre">${esc((S?.settings ?? pub)?.impressum || 'Der Vorstand hat hier noch keinen Text hinterlegt.')}</div></div>`,
  profil: () => `${back()}<h1 style="margin-bottom:16px">Passwort ändern</h1><form class="card" style="max-width:460px" data-form="password">${field('Aktuelles Passwort', '<input name="old" type="password" autocomplete="current-password" required>')}${newPw}<button class="btn main">Passwort ändern</button></form>`,
  app() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const done = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const I = `<section class="card"><h2>iPhone und iPad</h2><ol><li>Diese Seite in Safari öffnen.</li><li>Unten auf „Teilen“ tippen (Quadrat mit Pfeil nach oben).</li><li>„Zum Home-Bildschirm“ wählen und bestätigen.</li></ol><small>Apple erlaubt Webseiten nicht, das per Knopfdruck zu erledigen.</small></section>`;
    const A = `<section class="card"><h2>Android</h2>${installEvent ? '<button class="btn main" style="margin:12px 0" data-do="install">App installieren</button>' : ''}<ol><li>Diese Seite in Chrome öffnen.</li><li>Oben rechts auf das Menü mit den drei Punkten tippen.</li><li>„App installieren“ oder „Zum Startbildschirm hinzufügen“ wählen.</li></ol></section>`;
    return `${back(S ? 'mehr' : 'start')}<h1 style="margin-bottom:16px">Als App aufs Handy</h1>${done ? '<p class="note">Du nutzt die App bereits vom Startbildschirm.</p>' : ''}<div class="two">${ios ? I + A : A + I}</div>`;
  },
  benachrichtigungen() {
    const K = { forderung: ['Brettle', 'Forderungen, Antworten, Ergebnisse bestätigen, gelbe Markierung'], aufstellung: ['Aufstellung', 'Wenn du aufgestellt oder herausgenommen wirst'], aenderung: ['Absagen und Verlegungen', 'Bei Terminen, die dich betreffen'], erinnerung: ['Anmeldung vergessen', 'Etwa 16 Stunden vor der Frist, falls du noch nicht geantwortet hast'], ...(can('members.manage') ? { registrierung: ['Neue Registrierung', 'Wenn jemand auf Freischaltung wartet'] } : {}) };
    const dev = !push.supported ? (push.isIos && !push.installed() ? '<p>Auf dem iPhone gehen Nachrichten nur, wenn die App auf dem Home-Bildschirm liegt.</p><a class="btn main" href="#/app">So geht das</a>' : '<p>Dieser Browser unterstützt keine Nachrichten.</p>')
      : pushOn ? '<p><span class="pill ja">Eingeschaltet</span></p><div class="row"><button class="btn" data-do="pushTest">Testnachricht schicken</button><button class="btn red" data-do="pushOff">Ausschalten</button></div>' : '<p>Auf diesem Gerät ausgeschaltet.</p><button class="btn main" data-do="pushOn">Einschalten</button>';
    return `${back()}<h1 style="margin-bottom:16px">Benachrichtigungen</h1><div class="two"><section class="card"><h2 style="margin-bottom:10px">Dieses Gerät</h2>${dev}</section><section class="card"><h2>Worüber?</h2>${Object.entries(K).map(([k, [a, b]]) => `<label class="c"><input type="checkbox" data-push="${k}" ${S.me.push_off.includes(k) ? '' : 'checked'}><span>${a}<small>${b}</small></span></label>`).join('')}<small>Gilt für alle deine Geräte.</small></section></div>`;
  },
  registrieren(token) {
    if (token) return `<div class="login"><h1>Registrierung abschließen</h1><p>Lege dein Passwort fest. Danach schaltet dich der Verein frei.</p><form class="card" data-form="finish">${newPw}<p class="err" role="alert" hidden></p><button class="btn main">Konto erstellen</button></form><p><a href="#/registrieren">Neuen Link anfordern</a></p></div>`;
    if (S) return V.start();
    if (regSent) return `<div class="login"><h1>Schau in dein Postfach</h1><p>Wir haben dir eine E-Mail an <b>${esc(regSent)}</b> geschickt. Öffne den Link darin und lege dein Passwort fest.</p><p>Nichts angekommen? Sieh auch im Spam-Ordner nach. Nach fünf Minuten kannst du es noch einmal versuchen.</p><div class="row" style="justify-content:center"><button class="btn" data-do="regAgain">Andere Adresse</button><a class="btn main" href="#/start">Zur Anmeldung</a></div></div>`;
    return `<div class="login"><h1>Konto registrieren</h1><p>Für Mitglieder der Dart-Schützen. Der Verein schaltet dein Konto danach frei.</p><form class="card" data-form="register">${field('Vor- und Nachname', '<input name="name" autocomplete="name" maxlength="40" required>')}${field('E-Mail', '<input name="email" type="email" autocomplete="email" required>')}<p class="err" role="alert" hidden></p><button class="btn main">Registrieren</button></form><p><a href="#/start">Ich habe schon ein Konto</a>, <a href="#/impressum">Datenschutz</a></p></div>`;
  },
  kalender() {
    const u = `${api.URL_}/functions/v1/kalender?token=${S.me.calendar_token}`, w = u.replace(/^https?/, 'webcal');
    return `${back()}<h1 style="margin-bottom:10px">Termine in deinen Kalender</h1><p>Enthalten sind alle Trainings, Versammlungen und die Spiele deiner Mannschaft${myTeams().length ? ` (${myTeams().map(t => esc(team(t)?.name)).join(', ')})` : ''}. Änderungen kommen automatisch nach, je nach Kalender innerhalb weniger Stunden bis zu einem Tag.</p>
      <div class="two"><section class="card"><h2>Abonnieren</h2><div class="row" style="margin:12px 0"><a class="btn main" href="${esc(w)}">iPhone, iPad oder Mac</a><a class="btn main" target="_blank" rel="noopener" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(w)}">Google Kalender</a></div>
      <p><small>Google auf Android: Falls sich die Kalender-App öffnet, ohne nachzufragen, den Link einmal am Computer oder in Chrome mit „Desktopwebsite“ öffnen. Danach erscheint der Kalender auch auf dem Handy.</small></p>
      <p>Für Outlook und andere Kalender diesen Link als Internetkalender hinzufügen:</p><p class="url">${esc(u)}</p><button class="btn" data-do="copy" data-t="${esc(u)}">Link kopieren</button></section>
      <section class="card"><h2>Einmalig importieren</h2><p>Lädt alle Termine als Datei. Spätere Änderungen kommen dann nicht nach.</p><button class="btn" data-do="ics">Datei herunterladen</button>
      <h2 style="margin-top:24px">Link erneuern</h2><p>Der Link ist persönlich. Wenn du ihn versehentlich geteilt hast, mach ihn hier ungültig.</p><button class="btn" data-do="newToken">Neuen Link erstellen</button></section></div>`;
  },
  'neues-passwort': () => `<div class="login"><h1>Neues Passwort</h1><form class="card" data-form="recover">${newPw}<button class="btn main">Speichern und anmelden</button></form></div>`,
};
const newPw = field('Neues Passwort', '<input name="pw" type="password" autocomplete="new-password" minlength="8" required>', 'Mindestens 8 Zeichen') + field('Neues Passwort wiederholen', '<input name="pw2" type="password" autocomplete="new-password" minlength="8" required>');
export const short = t => t.name.replace('Dart-Schützen Gomaringen', 'Mannschaft');
const table = t => `<table class="tab"><thead><tr><th>Pl.</th><th>Mannschaft</th><th>Sp.</th><th class="w">G</th><th class="w">U</th><th class="w">V</th><th>Sets</th><th>Pkt.</th></tr></thead><tbody>${t.league_table.map(r => `<tr ${r.name === t.name ? 'class="own"' : ''}><td>${+r.rank}</td><td>${esc(r.name)}</td><td>${+r.games}</td><td class="w">${+r.w}</td><td class="w">${+r.d}</td><td class="w">${+r.l}</td><td>${+r.sf}:${+r.sa}</td><td><b>${+r.points}</b></td></tr>`).join('')}</tbody></table>${t.synced_at ? `<p><small>Stand ${fStamp(t.synced_at)} Uhr, wird jede Nacht aktualisiert</small></p>` : ''}`;
const hidePush = () => { try { return !!localStorage.getItem('dsg-push-spaeter'); } catch { return true; } };
const publicBoard = () => pub?.board.length ? `<div class="boardwrap">${boardSvg(pub.board)}</div><p class="key"><span><i class="y"></i>Gelbe Markierung</span></p>` : '<p class="empty">Das Brettle ist gerade nur für Mitglieder sichtbar.</p>';
const loginPage = () => `<div class="login"><img class="logo" src="icons/logo-hell.png" alt="Logo der Dart-Schützen Gomaringen, seit 2016"><h1>Anmelden</h1><p>Noch kein Konto? <a href="#/registrieren">Jetzt registrieren</a></p><form class="card" data-form="login">${field('E-Mail', '<input name="email" type="email" autocomplete="username" required>')}${field('Passwort', '<input name="pw" type="password" autocomplete="current-password" required>')}<p class="err" role="alert" hidden></p><div class="row"><button class="btn main">Anmelden</button><button type="button" class="btn" data-do="forgot">Passwort vergessen</button></div></form></div>
  <section><h2 style="text-align:center">Das Brettle</h2>${publicBoard()}</section><p class="row" style="justify-content:center"><a href="#/app">Als App aufs Handy</a><a href="#/regeln">Brettle-Regeln</a><a href="#/impressum">Impressum und Datenschutz</a></p>`;

const waitPage = () => `<div class="login"><img class="logo" src="icons/logo-hell.png" alt=""><h1>Fast geschafft, ${esc(waiting.name)}</h1><p>Dein Konto wartet auf die Freischaltung durch den Verein. Sobald es so weit ist, bekommst du eine E-Mail an ${esc(waiting.email)}.</p><div class="row" style="justify-content:center"><button class="btn main" data-do="recheck">Nochmal prüfen</button><button class="btn" data-do="logout">Abmelden</button></div></div><section><h2 style="text-align:center">Das Brettle</h2>${publicBoard()}</section>`;

// --- Anzeige ---------------------------------------------------------------------
export function render() {
  const [route, arg] = (location.hash.replace(/^#\//, '') || 'start').split('/');
  let html;
  nav.hidden = !S || S.me.must_change_password;
  if (['neues-passwort', 'registrieren'].includes(route) && arg) html = V[route](arg);
  else if (!S) html = ['brettle', 'regeln', 'impressum', 'app', ...(waiting ? [] : ['registrieren'])].includes(route) ? V[route]() : waiting ? waitPage() : loginPage();
  else if (S.me.must_change_password) html = `<div class="login"><h1>Willkommen, ${name(S.me.id)}</h1><p>Lege jetzt dein eigenes Passwort fest. Das aus der E-Mail gilt danach nicht mehr.</p><form class="card" data-form="first">${newPw}<button class="btn main">Speichern</button></form></div>`;
  else html = (V[route] || admin.pages[route] || V.start)(arg);
  const same = shown === location.hash, y = scrollY; shown = location.hash;
  const typing = same && main.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]),textarea,select');
  if (!typing) { main.innerHTML = html; scrollTo(0, same ? y : 0); }
  if (S) {
    const tab = { termin: 'termine', regeln: 'brettle' }[route] || (['start', 'termine', 'brettle', 'teams'].includes(route) ? route : 'mehr');
    nav.innerHTML = [['start', 'Start', 'home'], ['termine', 'Termine', 'cal'], ['brettle', 'Brettle', 'board'], ['teams', 'Teams', 'team'], ['mehr', 'Mehr', 'more']].map(([r, l, i]) => `<a href="#/${r}" ${tab === r ? 'aria-current="page"' : ''}>${icon(i)}${l}${r === 'brettle' && needsMe().length ? '<i title="Wartet auf dich"></i>' : ''}</a>`).join('');
  }
}

// --- Aktionen ----------------------------------------------------------------------
const ev = id => S.events.find(e => e.id === id), ch = id => S.challenges.find(c => c.id === id);
const pickList = (sel, first) => { const row = m => check('m', m.id, esc(m.name), sel.includes(m.id), first.hint(m)); const a = active(), x = a.filter(first.test), y = a.filter(m => !first.test(m)); return x.map(row).join('') + (y.length ? `<details ${x.length ? '' : 'open'}><summary style="padding:10px 0;font-weight:600">Weitere Mitglieder</summary>${y.map(row).join('')}</details>` : ''); };
const D = {
  signup: d => { const e = ev(d.id), my = e.signups[S.me.id]; return act(api.rpc('set_signup', { p_event: d.id, p_status: my?.s === d.s ? null : d.s, p_comment: my?.c || '' }), my?.s === d.s ? 'Antwort entfernt' : 'Gespeichert'); },
  comment: d => { const my = ev(d.id).signups[S.me.id]; sheet('Kommentar', field('Kommentar für alle sichtbar', `<input name="c" maxlength="200" value="${esc(my.c)}">`, 'Zum Beispiel „komme erst um 21 Uhr“'), f => act(api.rpc('set_signup', { p_event: d.id, p_status: my.s, p_comment: f.get('c') }))); },
  filter: d => { filter = d.f; render(); }, past: () => { past = !past; render(); },
  lineup: d => { const e = ev(d.id); sheet('Aufstellung festlegen', pickList(e.lineup, { test: m => m.teams.includes(e.team_id) || e.lineup.includes(m.id) || e.signups[m.id]?.s === 'ja', hint: m => { const s = e.signups[m.id]; return s?.s ? status[s.s] + (s.c ? ': ' + esc(s.c) : '') : 'Keine Antwort'; } }), f => act(api.rpc('set_lineup', { p_event: d.id, p_members: f.getAll('m') }), 'Aufstellung gespeichert')); },
  attendance: d => { const e = ev(d.id), sel = active().filter(m => e.attendance_closed_at ? e.signups[m.id]?.p : e.signups[m.id]?.s === 'ja').map(m => m.id);
    sheet('Wer war da?', `<p>Wichtig für § 7: Wer ${S.settings.absence_weeks} Wochen in Folge fehlt, fällt am Brettle auf den letzten Platz.</p>` + pickList(sel, { test: m => slotOf(m.id) || m.teams.length || sel.includes(m.id), hint: m => e.signups[m.id]?.s ? 'Angemeldet: ' + status[e.signups[m.id].s] : '' }), f => act(api.rpc('set_attendance', { p_event: d.id, p_present: f.getAll('m') }), 'Anwesenheit gespeichert')); },
  forOther: d => sheet('Für andere eintragen', field('Mitglied', `<select name="m">${opts(active().map(m => [m.id, m.name]))}</select>`) + field('Antwort', `<select name="s">${opts([...Object.entries(status), ['', 'Keine Antwort']])}</select>`) + field('Kommentar', '<input name="c" maxlength="200">'), f => act(api.rpc('set_signup', { p_event: d.id, p_status: f.get('s') || null, p_comment: f.get('c'), p_member: f.get('m') }), 'Gespeichert')),
  player: d => {
    const b = S.board.find(x => x.member_id === d.id), me = d.id === S.me.id, y = S.yellows.find(x => x.member_id === d.id), ok = b.check && !b.check.reason, games = S.challenges.filter(c => c.status === 'gespielt' && [c.challenger, c.opponent].includes(d.id)).slice(0, 5);
    const t = new Date(S.now), h = Number(fTime(t).slice(0, 2)) * 60 + Number(fTime(t).slice(3));
    const train = S.events.some(e => e.kind === 'training' && e.occurs_on === S.club_day && !e.cancelled && new Date(e.starts_at) <= t), free = !train || h >= 1410 || h < 240 || S.events.some(e => e.kind === 'spiel' && e.occurs_on === S.club_day && !e.cancelled);
    sheet(member(d.id).name, `<p><b>Platz ${b.slot}</b>${me ? ', das bist du' : ''}</p>${y ? `<p class="note">Gelbe Markierung. Nachholspiel gegen ${name(y.by_member)}.</p>` : ''}
      ${ok ? `<p>${b.check.kind === 'revanche' ? 'Revanche am selben Tag. Darf ohne Gelb abgelehnt werden.' : free ? 'Gerade ist die Forderung freiwillig (kein laufendes Training, Spieltag oder nach 23:30 Uhr). Ein Nein gibt kein Gelb.' : 'Fordere persönlich im Vereinsheim. Ihr spielt noch heute Abend.'}</p>` : !me && b.check?.reason ? `<p>${esc(b.check.reason)}</p>` : ''}
      ${games.length ? `<h3>Letzte Spiele</h3><ul class="list">${games.map(c => `<li><span class="g">${name(c.challenger)} gegen ${name(c.opponent)}</span><span class="pill ${c.winner === d.id ? 'win' : 'nein'}">${c.walkover ? 'kampflos' : c.challenger === d.id ? `${c.legs_c}:${c.legs_o}` : `${c.legs_o}:${c.legs_c}`}</span></li>`).join('')}</ul>` : ''}`,
      ok ? () => act(api.rpc('challenge', { p_opponent: d.id }), 'Forderung ist raus') : null, { ok: b.check?.kind === 'revanche' ? 'Revanche fordern' : 'Fordern' });
  },
  answer: d => { const c = ch(d.id), go = () => act(api.rpc('answer_challenge', { p_id: d.id, p_answer: d.a }), { annehmen: 'Angenommen. Gut Dart!', ablehnen: 'Abgelehnt', abwesend: 'Eingetragen' }[d.a]);
    if (d.a === 'ablehnen' && !c.voluntary) ask('Wirklich ablehnen?', `${member(c.opponent).name} bekommt dann eine gelbe Markierung und muss beim nächsten gemeinsamen Training gegen ${member(c.challenger).name} antreten.`, 'Ablehnen', go); else return go(); },
  withdraw: d => ask('Forderung zurückziehen?', 'Die Forderung wird ohne Wertung beendet.', 'Zurückziehen', () => act(api.rpc('withdraw_challenge', { p_id: d.id }))),
  makeup: d => act(api.rpc('start_makeup', { p_yellow: d.id }), 'Nachholspiel läuft'),
  result: d => { const c = ch(d.id), n = [0, 1, 2, 3].map(x => [x, x]);
    sheet('Ergebnis eintragen', `<div class="g2">${field(name(c.challenger), `<select name="c">${opts(n)}</select>`, 'Legs')}${field(name(c.opponent), `<select name="o">${opts(n)}</select>`, 'Legs')}</div>${field('Kampflos', `<select name="w">${opts([['', 'Nein, wurde gespielt'], [c.challenger, `${member(c.challenger).name} gewinnt kampflos`], [c.opponent, `${member(c.opponent).name} gewinnt kampflos`]])}</select>`, 'Wenn jemand unentschuldigt nicht antritt')}`,
      async f => { const w = f.get('w') || null, r = await act(api.rpc('report_result', { p_id: d.id, p_c: w ? null : +f.get('c'), p_o: w ? null : +f.get('o'), p_walkover: w })); toast(r === 'gespielt' ? 'Ergebnis gewertet' : 'Eingetragen. Die andere Person muss noch bestätigen.'); }); },
  confirm: d => act(api.rpc('confirm_result', { p_id: d.id, p_ok: !!d.ok }), d.ok ? 'Ergebnis gewertet' : 'Zurückgegeben. Tragt das Ergebnis neu ein.'),
  recheck: async () => { await load(); if (waiting) toast('Noch nicht freigeschaltet'); },
  regAgain: () => { regSent = ''; render(); },
  hidePush: () => { localStorage.setItem('dsg-push-spaeter', '1'); render(); },
  pushOn: async () => { await push.enable(); pushOn = true; await load(); toast('Nachrichten sind eingeschaltet'); },
  pushOff: async () => { await push.disable(); pushOn = false; await load(); toast('Nachrichten sind ausgeschaltet'); },
  pushTest: () => act(api.rpc('push_test'), 'Testnachricht ist unterwegs'),
  logout: async () => { await push.disable().catch(() => {}); pushOn = false; await api.logout(); S = waiting = null; pub = null; last = ''; location.hash = '#/start'; await load(); },
  forgot: () => sheet('Passwort vergessen', field('E-Mail', '<input name="email" type="email" required autocomplete="username">') + '<p>Wenn die Adresse bekannt ist, bekommst du einen Link per E-Mail.</p>', async f => { await api.fn('konto', { action: 'vergessen', email: f.get('email') }); toast('Schau in dein Postfach.'); }, { ok: 'Link schicken' }),
  copy: async d => { await navigator.clipboard.writeText(d.t); toast('Kopiert'); },
  ics: async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await api.rpc('calendar_feed', { p_token: S.me.calendar_token })], { type: 'text/calendar' })); a.download = 'dart-schuetzen.ics'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  newToken: () => ask('Neuen Link erstellen?', 'Der alte Link funktioniert dann nicht mehr. Bestehende Abos musst du neu einrichten.', 'Erstellen', () => act(api.rpc('new_calendar_token'), 'Neuer Link erstellt')),
  install: async () => { const e = installEvent; installEvent = null; await e?.prompt(); render(); },
  ...admin.actions,
};
const same2 = f => { if (f.get('pw') !== f.get('pw2')) throw new Error('Die beiden Passwörter sind verschieden.'); return f.get('pw'); };
const F = {
  login: async f => { await api.login(f.get('email'), f.get('pw')); location.hash = '#/start'; await load(); },
  register: async f => { const email = f.get('email').trim(); await api.fn('konto', { action: 'registrieren', email, name: f.get('name') }); regSent = email; render(); },
  finish: async f => { const pw = same2(f), { email } = await api.fn('konto', { action: 'abschliessen', token: location.hash.split('/')[2], password: pw }); push.kick(); await api.login(email, pw); history.replaceState(null, '', '#/start'); await load(); },
  first: async f => { await api.setPassword(same2(f)); await api.rpc('password_changed'); await load(); toast('Passwort gespeichert'); },
  recover: async f => { const pw = same2(f); if (!F.ok) { await api.verifyRecovery(location.hash.split('/')[2]); F.ok = true; } await api.setPassword(pw); await api.rpc('password_changed'); F.ok = false; history.replaceState(null, '', '#/start'); await load(); toast('Passwort gespeichert'); },
  password: async f => { const pw = same2(f); await api.checkPassword(S.me.email, f.get('old')).catch(e => { throw e.status === 400 ? new Error('Das aktuelle Passwort stimmt nicht.') : e; }); await api.setPassword(pw); toast('Passwort geändert'); location.hash = '#/mehr'; },
};
addEventListener('click', async e => {
  const b = e.target.closest('[data-do]'); if (!b) return;
  if (b.tagName === 'BUTTON') b.disabled = true;
  try { await D[b.dataset.do](b.dataset); } catch (x) { toast(x.message, true); if (S && !api.loggedIn()) await load().catch(() => {}); }
  b.disabled = false;
});
addEventListener('keydown', e => { if (['Enter', ' '].includes(e.key) && e.target.matches?.('g[data-do]')) { e.preventDefault(); D[e.target.dataset.do](e.target.dataset); } });
addEventListener('submit', async e => {
  const k = e.target.dataset.form; if (!k) return; e.preventDefault();
  const b = e.target.querySelector('.btn.main'); b.disabled = true;
  try { document.activeElement?.blur(); await F[k](new FormData(e.target)); }
  catch (x) { const p = e.target.querySelector('.err'); if (p) { p.textContent = x.message; p.hidden = false; } else toast(x.message, true); }
  b.disabled = false;
});
addEventListener('change', async e => {
  if (!e.target.dataset?.push) return;
  const shownKinds = [...document.querySelectorAll('[data-push]')].map(x => x.dataset.push);
  const off = S.me.push_off.filter(x => !shownKinds.includes(x)).concat([...document.querySelectorAll('[data-push]')].filter(x => !x.checked).map(x => x.dataset.push));
  try { await api.rpc('push_prefs', { p_off: off }); S.me.push_off = off; toast('Gespeichert'); } catch (x) { toast(x.message, true); }
});
navigator.serviceWorker?.addEventListener('message', e => { if (typeof e.data?.open === 'string' && e.data.open.startsWith('#/')) { location.hash = e.data.open; quiet(); } });
addEventListener('hashchange', () => { document.getElementById('sheet').close(); render(); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (location.hash === '#/app') render(); });
const quiet = () => { if ((S || waiting) && !document.hidden) load(false).catch(() => {}); };
document.addEventListener('visibilitychange', quiet); setInterval(quiet, 45_000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

push.active().then(x => { pushOn = x; if (location.hash === '#/benachrichtigungen' && S) render(); }).catch(() => {});
if (!api.configured) main.innerHTML = '<div class="login"><h1>Bald geht’s los</h1><p>Die App ist noch nicht mit der Vereinsdatenbank verbunden.</p></div>';
else load().catch(e => { main.innerHTML = `<div class="login"><h1>Das hat nicht geklappt</h1><p>${esc(e.message)}</p><button class="btn main" onclick="location.reload()">Nochmal versuchen</button></div>`; });
