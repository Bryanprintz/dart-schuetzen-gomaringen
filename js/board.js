import { esc } from './util.js';
const SIZES = [1, 2, 3, 4, 5, 6, 5, 4, 3];
export const SLOTS = SIZES.reduce((a, b) => a + b);
export function pos(slot) {
  let n = slot, r = 0;
  while (n > (SIZES[r] ?? 3)) { n -= SIZES[r] ?? 3; r++; }
  return { row: r + 1, x: 500 + (n - 1 - ((SIZES[r] ?? 3) - 1) / 2) * 158, y: 172 + r * 92 };
}
// tags: [{slot, name, yellow, cls, id}]
export function boardSvg(tags) {
  const max = Math.max(26, ...tags.map(t => t.slot)), by = new Map(tags.map(t => [t.slot, t]));
  let out = '';
  for (let s = 1; s <= max; s++) {
    const p = pos(s), t = by.get(s);
    out += `<path class="hook" d="M${p.x} ${p.y - 52}v16"/>`;
    if (!t) continue;
    const size = Math.min(37, 255 / t.name.length);
    out += `<g class="tag ${t.cls || ''}" ${t.id ? `data-do="player" data-id="${esc(t.id)}" role="button" tabindex="0"` : ''} aria-label="Platz ${s}: ${esc(t.name)}${t.yellow ? ', gelbe Markierung' : ''}">
      <ellipse class="sh" cx="${p.x + 3}" cy="${p.y + 6}" rx="74" ry="41"/><ellipse class="wood" cx="${p.x}" cy="${p.y}" rx="74" ry="41"/><circle class="hole" cx="${p.x}" cy="${p.y - 32}" r="4"/><path class="hook" d="M${p.x} ${p.y - 52}v20"/>
      <text x="${p.x}" y="${p.y + size * .36}" font-size="${size}">${esc(t.name)}</text>${t.yellow ? `<circle class="yellow" cx="${p.x + 55}" cy="${p.y - 27}" r="14"/>` : ''}</g>`;
  }
  const grain = [[60, 330], [120, 560], [300, 760], [420, 640], [560, 830], [640, 420], [760, 700], [880, 520], [330, 900], [700, 890]].map(([x, y], i) => `<path class="grain" d="M${x} ${y}c60 ${i % 2 ? 9 : -9} 130 ${i % 3 ? -7 : 8} 210 2"/>`).join('');
  return `<svg class="board" viewBox="0 0 1000 1000" role="group" aria-label="Brettle">
    <defs><radialGradient id="lid" cx=".4" cy=".32" r=".8"><stop offset="0" stop-color="#6b4029"/><stop offset=".6" stop-color="#4a2918"/><stop offset="1" stop-color="#2f180d"/></radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#94602f"/><stop offset=".5" stop-color="#6a3d1d"/><stop offset="1" stop-color="#4a2712"/></linearGradient>
    <linearGradient id="tagw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4dfa6"/><stop offset="1" stop-color="#dcb970"/></linearGradient>
    <clipPath id="disc"><circle cx="500" cy="500" r="472"/></clipPath><path id="arc" d="M97 540A405 405 0 1 1 903 540"/></defs>
    <circle cx="500" cy="500" r="498" fill="url(#rim)"/><circle cx="500" cy="500" r="472" fill="url(#lid)"/>
    <g clip-path="url(#disc)">${grain}<path class="plank" d="M205 0V1000M462 0V1000M742 0V1000"/></g>
    <text class="arc"><textPath href="#arc" startOffset="50%">DART-SCHÜTZEN GOMARINGEN</textPath></text>${out}</svg>`;
}
