export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = 'Europe/Berlin';
const f = o => { const x = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, ...o }); return d => x.format(new Date(d)); };
export const fTime = f({ hour: '2-digit', minute: '2-digit' });
export const fDay = f({ weekday: 'short', day: '2-digit', month: '2-digit' });
export const fLong = f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fMonth = f({ month: 'long', year: 'numeric' });
export const fWd = f({ weekday: 'short' });
export const fD = f({ day: 'numeric' });
export const fMon = f({ month: 'short' });
export const fStamp = f({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
// ISO -> Wert für <input type="datetime-local"> in deutscher Zeit
export const toInput = d => d ? new Date(d).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T') : '';
export const WD = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
// Turnier auf 0 Uhr: Uhrzeit noch nicht bekannt
export const allDay = e => e.kind === 'turnier' && fTime(e.starts_at) === '00:00';
export const KIND = { training: 'Training', spiel: 'Ligaspiel', turnier: 'Turnier', versammlung: 'Versammlung', sonstiges: 'Sonstiges' };

const P = { home: 'M3 11 12 4l9 7v9h-6v-6H9v6H3z', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', board: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5v.01M9 12v.01M15 12v.01M7.5 16v.01M12 16v.01M16.5 16v.01',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.300.8 3.5 2.700 3.5 5.5', more: 'M4 7h16M4 12h16M4 17h16',
  right: 'M9 5l7 7-7 7', left: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', pin: 'M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2' };
export const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

export function toast(msg, bad = false) {
  const t = document.getElementById('toast'); t.textContent = msg; t.className = bad ? 'show bad' : 'show';
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3000);
}
// Dialog mit Formular. onSubmit(data, form, submitter) – Fehler bleiben im Dialog sichtbar.
export function sheet(title, body, onSubmit, { ok = 'Speichern', extra = '' } = {}) {
  const d = document.getElementById('sheet');
  d.innerHTML = `<form method="dialog" novalidate><header><h2>${esc(title)}</h2><button type="button" class="x" data-close aria-label="Schließen">×</button></header>
    <div class="body">${body}<p class="err" role="alert" hidden></p></div>
    <footer>${extra}${onSubmit ? `<button class="btn main" value="ok">${esc(ok)}</button>` : '<button type="button" class="btn" data-close>Schließen</button>'}</footer></form>`;
  const form = d.querySelector('form');
  d.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => d.close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    if (!onSubmit) return d.close();
    const err = d.querySelector('.err'), btns = [...d.querySelectorAll('footer button')];
    if (!form.reportValidity()) return;
    btns.forEach(b => { b.disabled = true; }); err.hidden = true;
    try { if (await onSubmit(new FormData(form), form, e.submitter?.value) !== false && d.contains(form)) d.close(); }
    catch (x) { err.textContent = x.message; err.hidden = false; }
    btns.forEach(b => { b.disabled = false; });
  };
  if (!d.open) d.showModal();
  return d;
}
export const ask = (title, text, ok, fn_) => sheet(title, `<p>${esc(text)}</p>`, fn_, { ok });
export const field = (label, html, hint = '') => `<label class="f"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ''}</label>`;
export const check = (name, val, label, on, hint = '') => `<label class="c"><input type="checkbox" name="${name}" value="${esc(val)}" ${on ? 'checked' : ''}><span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
export const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
