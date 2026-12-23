// Erzeugt supabase/03_seed.sql: node tools/seed.mjs liga47.html liga50.html
import fs from 'node:fs';
import { parseLeague, parseTable } from '../supabase/functions/spielplan/parse.js';
const q = s => `'${String(s).replace(/'/g, "''")}'`;
const teams = [['Dart-Schützen Gomaringen I', 'Bezirksliga A', 47, process.argv[2]], ['Dart-Schützen Gomaringen II', 'Kreisliga A', 50, process.argv[3]]];
const today = process.argv[4];
const venues = [
  ['TB Gingen Bulls', 'TB Gingen Clubhaus, Lessingstr. 17, 73333 Gingen/Fils'], ['DC Blaurädle Blaubeuren', 'Vereinsheim, Bleiche 5, 89143 Blaubeuren'],
  ['1. DC Göppingen', 'Vereinsheim, Töbele 3, 73037 Göppingen'], ['1. DC Allmendingen', 'Vereinsheim, Ried 5, 89604 Allmendingen'],
  ['FC Schelklingen/Alb', 'Johannes-Stöffler-Grundschule, Hinter der Kirche 4, 89601 Justingen'], ['SV Niederhofen', 'Altes Sportheim, Härtleweg 17, 89604 Schwörzkirch'],
  ['WSV Mehrstetten', 'Vereinsheim, Bleiche, 72537 Mehrstetten'], ['Kellerfreunde DJK Göppingen', 'DJK-Vereinsheim am Bürgerhölzle, 73037 Göppingen'],
  ['TSV Kleinengstingen', 'Havanna No 5, Raiffeisenstraße 3, 72829 Engstingen'], ['TSV Game Over', 'Kulturkneipe Löwen, Eichgartenstr. 27, 72768 Reutlingen'],
  ['TSV Oberhausen', 'Sportheim, Hirschsprung 1, 72805 Lichtenstein'], ['SV Walddorf', 'Sportgaststätte Weiherwiesen, Weiherwiesen 5, 72141 Walddorfhäslach'],
];
let sql = `-- Grunddaten: Mannschaften, Rollen, Spielorte, Training, Spielplan 2026/2027 (Quelle: dvos.de)
insert into app.venues(prefix, location) values\n${venues.map(v => `  (${q(v[0])}, ${q(v[1])})`).join(',\n')};

insert into app.roles(name, permissions, team_scoped, system, sort) values
  ('Admin', '{*}', false, true, 0),
  ('Vorstand', '{members.manage,roles.manage,settings.manage,events.manage,lineup.manage,attendance.manage,roster.manage}', false, false, 1),
  ('Trainer', '{events.manage,attendance.manage}', false, false, 2),
  ('Teamcaptain', '{events.manage,lineup.manage,attendance.manage,roster.manage}', true, false, 3),
  ('Co-Captain', '{lineup.manage,attendance.manage}', true, false, 4),
  ('Ranglistenleitung', '{brettle.manage}', false, false, 5);

insert into app.series(kind, title, weekday, start_time, end_time, location, from_date, deadline_days, deadline_time, skip_home_match) values
  ('training', 'Training', 1, '19:30', '00:00', (select home_location from app.settings), ${q(today)}, 0, '10:00', false),
  ('training', 'Training', 2, '19:30', '00:00', (select home_location from app.settings), ${q(today)}, 0, '10:00', true);
`;
teams.forEach(([name, league, id, file], i) => {
  const html = fs.readFileSync(file, 'utf8'), m = parseLeague(html, name, id), tab = parseTable(html);
  console.log('Tabelle:', tab.length, 'Mannschaften,', JSON.stringify(tab.find(t => t.name === name)));
  console.log(name, m.length, 'Spiele,', m.filter(x => x.result).length, 'mit Ergebnis,', m.filter(x => x.home).length, 'Heimspiele');
  sql += `\ninsert into app.teams(name, league, league_url, sort) values (${q(name)}, ${q(league)}, 'https://www.dvos.de/liga.php?a_liga=${id}&p=1', ${i + 1});
select app.do_import((select id from app.teams where name = ${q(name)}), $j$${JSON.stringify(m).replace(/\},\{/g, '},\n{')}$j$::jsonb,\n$j$${JSON.stringify(tab)}$j$::jsonb);\n`;
});
sql += '\nselect app.ensure_events();\n';
fs.writeFileSync('supabase/03_seed.sql', sql);
