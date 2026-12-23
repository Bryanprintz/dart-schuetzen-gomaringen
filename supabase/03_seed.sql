-- Grunddaten: Mannschaften, Rollen, Spielorte, Training, Spielplan 2026/2027 (Quelle: dvos.de)
insert into app.venues(prefix, location) values
  ('TB Gingen Bulls', 'TB Gingen Clubhaus, Lessingstr. 17, 73333 Gingen/Fils'),
  ('DC Blaurädle Blaubeuren', 'Vereinsheim, Bleiche 5, 89143 Blaubeuren'),
  ('1. DC Göppingen', 'Vereinsheim, Töbele 3, 73037 Göppingen'),
  ('1. DC Allmendingen', 'Vereinsheim, Ried 5, 89604 Allmendingen'),
  ('FC Schelklingen/Alb', 'Johannes-Stöffler-Grundschule, Hinter der Kirche 4, 89601 Justingen'),
  ('SV Niederhofen', 'Altes Sportheim, Härtleweg 17, 89604 Schwörzkirch'),
  ('WSV Mehrstetten', 'Vereinsheim, Bleiche, 72537 Mehrstetten'),
  ('Kellerfreunde DJK Göppingen', 'DJK-Vereinsheim am Bürgerhölzle, 73037 Göppingen'),
  ('TSV Kleinengstingen', 'Havanna No 5, Raiffeisenstraße 3, 72829 Engstingen'),
  ('TSV Game Over', 'Kulturkneipe Löwen, Eichgartenstr. 27, 72768 Reutlingen'),
  ('TSV Oberhausen', 'Sportheim, Hirschsprung 1, 72805 Lichtenstein'),
  ('SV Walddorf', 'Sportgaststätte Weiherwiesen, Weiherwiesen 5, 72141 Walddorfhäslach');

insert into app.roles(name, permissions, team_scoped, system, sort) values
  ('Admin', '{*}', false, true, 0),
  ('Vorstand', '{members.manage,roles.manage,settings.manage,events.manage,lineup.manage,attendance.manage,roster.manage}', false, false, 1),
  ('Trainer', '{events.manage,attendance.manage}', false, false, 2),
  ('Teamcaptain', '{events.manage,lineup.manage,attendance.manage,roster.manage}', true, false, 3),
  ('Co-Captain', '{lineup.manage,attendance.manage}', true, false, 4),
  ('Ranglistenleitung', '{brettle.manage}', false, false, 5);

insert into app.series(kind, title, weekday, start_time, end_time, location, from_date, deadline_days, deadline_time, skip_home_match) values
  ('training', 'Training', 1, '19:30', '00:00', (select home_location from app.settings), '2026-12-28', 0, '10:00', false),
  ('training', 'Training', 2, '19:30', '00:00', (select home_location from app.settings), '2026-12-28', 0, '10:00', true);

insert into app.teams(name, league, league_url, sort) values ('Dart-Schützen Gomaringen I', 'Bezirksliga A', 'https://www.dvos.de/liga.php?a_liga=47&p=1', 1);
select app.do_import((select id from app.teams where name = 'Dart-Schützen Gomaringen I'), $j$[{"key":"2026/2027|47|1","date":"2026-09-23","round":1,"home":false,"opponent":"SV Niederhofen II","result":"6:4"},
{"key":"2026/2027|47|2","date":"2026-09-30","round":2,"home":true,"opponent":"DC Blaurädle Blaubeuren III","result":"7:3"},
{"key":"2026/2027|47|3","date":"2026-10-06","round":3,"home":false,"opponent":"TB Gingen Bulls III","result":"6:4"},
{"key":"2026/2027|47|4","date":"2026-10-14","round":4,"home":true,"opponent":"WSV Mehrstetten Fuenfnullois II","result":"8:2"},
{"key":"2026/2027|47|5","date":"2026-10-21","round":5,"home":false,"opponent":"1. DC Allmendingen III","result":"4:6"},
{"key":"2026/2027|47|6","date":"2026-11-03","round":6,"home":false,"opponent":"1. DC Göppingen III","result":"5:5"},
{"key":"2026/2027|47|7","date":"2026-11-11","round":7,"home":true,"opponent":"TB Gingen Bulls II","result":"5:5"},
{"key":"2026/2027|47|8","date":"2026-11-18","round":8,"home":true,"opponent":"DC Blaurädle Blaubeuren II","result":"7:3"},
{"key":"2026/2027|47|9","date":"2026-12-02","round":9,"home":false,"opponent":"FC Schelklingen/Alb I","result":"4:6"},
{"key":"2026/2027|47|10","date":"2027-01-20","round":10,"home":true,"opponent":"SV Niederhofen II","result":null},
{"key":"2026/2027|47|11","date":"2027-01-26","round":11,"home":false,"opponent":"DC Blaurädle Blaubeuren III","result":null},
{"key":"2026/2027|47|12","date":"2027-02-17","round":12,"home":true,"opponent":"TB Gingen Bulls III","result":null},
{"key":"2026/2027|47|13","date":"2027-02-23","round":13,"home":false,"opponent":"WSV Mehrstetten Fuenfnullois II","result":null},
{"key":"2026/2027|47|14","date":"2027-03-03","round":14,"home":true,"opponent":"1. DC Allmendingen III","result":null},
{"key":"2026/2027|47|15","date":"2027-03-10","round":15,"home":true,"opponent":"1. DC Göppingen III","result":null},
{"key":"2026/2027|47|16","date":"2027-03-17","round":16,"home":false,"opponent":"TB Gingen Bulls II","result":null},
{"key":"2026/2027|47|17","date":"2027-04-07","round":17,"home":false,"opponent":"DC Blaurädle Blaubeuren II","result":null},
{"key":"2026/2027|47|18","date":"2027-04-14","round":18,"home":true,"opponent":"FC Schelklingen/Alb I","result":null}]$j$::jsonb,
$j$[{"rank":1,"name":"TB Gingen Bulls III","games":9,"points":16,"sf":61,"sa":29,"w":8,"d":0,"l":1},{"rank":2,"name":"DC Blaurädle Blaubeuren II","games":9,"points":14,"sf":59,"sa":31,"w":7,"d":0,"l":2},{"rank":3,"name":"Dart-Schützen Gomaringen I","games":9,"points":12,"sf":52,"sa":38,"w":5,"d":2,"l":2},{"rank":4,"name":"1. DC Göppingen III","games":9,"points":11,"sf":44,"sa":46,"w":4,"d":3,"l":2},{"rank":5,"name":"1. DC Allmendingen III","games":9,"points":10,"sf":48,"sa":42,"w":4,"d":2,"l":3},{"rank":6,"name":"DC Blaurädle Blaubeuren III","games":9,"points":8,"sf":42,"sa":48,"w":3,"d":2,"l":4},{"rank":7,"name":"FC Schelklingen/Alb I","games":9,"points":7,"sf":40,"sa":50,"w":3,"d":1,"l":5},{"rank":8,"name":"SV Niederhofen II","games":9,"points":6,"sf":38,"sa":52,"w":3,"d":0,"l":6},{"rank":8,"name":"TB Gingen Bulls II","games":9,"points":6,"sf":38,"sa":52,"w":2,"d":2,"l":5},{"rank":10,"name":"WSV Mehrstetten Fuenfnullois II","games":9,"points":0,"sf":28,"sa":62,"w":0,"d":0,"l":9}]$j$::jsonb);

insert into app.teams(name, league, league_url, sort) values ('Dart-Schützen Gomaringen II', 'Kreisliga A', 'https://www.dvos.de/liga.php?a_liga=50&p=1', 2);
select app.do_import((select id from app.teams where name = 'Dart-Schützen Gomaringen II'), $j$[{"key":"2026/2027|50|1","date":"2026-09-22","round":1,"home":true,"opponent":"TSV Oberhausen I","result":"6:4"},
{"key":"2026/2027|50|2","date":"2026-09-30","round":2,"home":false,"opponent":"TSV Game Over  III","result":"4:6"},
{"key":"2026/2027|50|3","date":"2026-10-06","round":3,"home":true,"opponent":"TSV Game Over  IV","result":"4:6"},
{"key":"2026/2027|50|4","date":"2026-10-13","round":4,"home":true,"opponent":"TSV Kleinengstingen I","result":"6:4"},
{"key":"2026/2027|50|6","date":"2026-11-03","round":6,"home":true,"opponent":"SV Walddorf I","result":"6:4"},
{"key":"2026/2027|50|7","date":"2026-11-10","round":7,"home":false,"opponent":"1. DC Göppingen V","result":"6:4"},
{"key":"2026/2027|50|9","date":"2026-12-01","round":9,"home":true,"opponent":"SV Walddorf II","result":"8:2"},
{"key":"2026/2027|50|10","date":"2026-12-08","round":10,"home":false,"opponent":"Kellerfreunde DJK Göppingen II","result":"4:6"},
{"key":"2026/2027|50|11","date":"2026-12-15","round":11,"home":true,"opponent":"Kellerfreunde DJK Göppingen III","result":"6:4"},
{"key":"2026/2027|50|12","date":"2027-01-20","round":12,"home":false,"opponent":"TSV Oberhausen I","result":null},
{"key":"2026/2027|50|13","date":"2027-01-26","round":13,"home":true,"opponent":"TSV Game Over  III","result":null},
{"key":"2026/2027|50|14","date":"2027-02-16","round":14,"home":false,"opponent":"TSV Game Over  IV","result":null},
{"key":"2026/2027|50|15","date":"2027-02-23","round":15,"home":false,"opponent":"TSV Kleinengstingen I","result":null},
{"key":"2026/2027|50|17","date":"2027-03-10","round":17,"home":false,"opponent":"SV Walddorf I","result":null},
{"key":"2026/2027|50|18","date":"2027-03-16","round":18,"home":true,"opponent":"1. DC Göppingen V","result":null},
{"key":"2026/2027|50|20","date":"2027-04-14","round":20,"home":false,"opponent":"SV Walddorf II","result":null},
{"key":"2026/2027|50|21","date":"2027-04-20","round":21,"home":true,"opponent":"Kellerfreunde DJK Göppingen II","result":null},
{"key":"2026/2027|50|22","date":"2027-04-28","round":22,"home":false,"opponent":"Kellerfreunde DJK Göppingen III","result":null}]$j$::jsonb,
$j$[{"rank":1,"name":"Kellerfreunde DJK Göppingen II","games":9,"points":14,"sf":61,"sa":29,"w":7,"d":0,"l":2},{"rank":2,"name":"Dart-Schützen Gomaringen II","games":9,"points":14,"sf":52,"sa":38,"w":7,"d":0,"l":2},{"rank":3,"name":"TSV Kleinengstingen I","games":9,"points":13,"sf":59,"sa":31,"w":6,"d":1,"l":2},{"rank":4,"name":"TSV Game Over  IV","games":9,"points":13,"sf":53,"sa":37,"w":6,"d":1,"l":2},{"rank":5,"name":"TSV Oberhausen I","games":9,"points":12,"sf":50,"sa":40,"w":6,"d":0,"l":3},{"rank":6,"name":"SV Walddorf I","games":9,"points":9,"sf":47,"sa":43,"w":4,"d":1,"l":4},{"rank":7,"name":"Kellerfreunde DJK Göppingen III","games":9,"points":6,"sf":38,"sa":52,"w":2,"d":2,"l":5},{"rank":8,"name":"1. DC Göppingen V","games":9,"points":5,"sf":37,"sa":53,"w":2,"d":1,"l":6},{"rank":9,"name":"TSV Game Over  III","games":9,"points":4,"sf":34,"sa":56,"w":2,"d":0,"l":7},{"rank":10,"name":"SV Walddorf II","games":9,"points":0,"sf":19,"sa":71,"w":0,"d":0,"l":9}]$j$::jsonb);

select app.ensure_events();
