// Liest die Spiele einer Mannschaft aus einer DVOS-Ligaseite (liga.php?a_liga=..&p=1)
const toLines = html => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .split('\n').map(s => s.trim()).filter(Boolean);

export function parseLeague(html, team, leagueId) {
  const lines = toLines(html);
  const season = (lines.join(' ').match(/\b(20\d\d\/20\d\d)\b/) || [])[1];
  if (!season) throw new Error('Saison auf der DVOS-Seite nicht gefunden.');
  const out = [];
  let round = 0;
  for (let i = 0; i < lines.length; i++) {
    const r = lines[i].match(/^Spieltag (\d+)$/);
    if (r) { round = +r[1]; continue; }
    const d = lines[i].match(/^(?:Mo|Di|Mi|Do|Fr|Sa|So)\. (\d\d)\.(\d\d)\.(\d{4})$/);
    if (!d || !round) continue;
    const [a, b] = [lines[i + 1], lines[i + 2]];
    if (a !== team && b !== team) continue;
    if (a === 'spielfrei' || b === 'spielfrei') continue;
    const played = /^\d+$/.test(lines[i + 3]) && lines[i + 4] === ':' && /^\d+$/.test(lines[i + 5]);
    out.push({ key: `${season}|${leagueId}|${round}`, date: `${d[3]}-${d[2]}-${d[1]}`, round, home: a === team,
      opponent: a === team ? b : a, result: played ? `${lines[i + 3]}:${lines[i + 5]}` : null });
  }
  return out;
}

// Tabelle: die Seite enthält sie dreimal (Handy, Tablet, Desktop); nur die breite Fassung hat G/U/V
export function parseTable(html) {
  const l = toLines(html), head = ['Platz', 'Mannschaft', 'Spiele', 'Punkte', 'Sets', 'G', 'U', 'V'];
  let i = l.findIndex((_, k) => head.every((h, j) => l[k + j] === h));
  if (i < 0) return [];
  const out = [], num = /^\d+$/;
  for (i += head.length; num.test(l[i]) && !num.test(l[i + 1]); i += 10) {
    const [rank, name, games, points, sf, colon, sa, w, d, lost] = l.slice(i, i + 10);
    if (colon !== ':' || ![games, points, sf, sa, w, d, lost].every(x => num.test(x))) break;
    out.push({ rank: +rank, name, games: +games, points: +points, sf: +sf, sa: +sa, w: +w, d: +d, l: +lost });
  }
  return out;
}
