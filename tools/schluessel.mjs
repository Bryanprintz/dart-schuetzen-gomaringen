// Erzeugt die Geheimnisse für Push-Nachrichten und Zeitplan (nur einmal ausführen): node tools/schluessel.mjs
import fs from 'node:fs'; import { randomBytes } from 'node:crypto';
const f = 'privat/geheimnisse.env';
if (fs.existsSync(f)) { console.log(`${f} gibt es schon. Neue Schlüssel würden alle angemeldeten Geräte abmelden.`); process.exit(1); }
const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']), { x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey);
fs.mkdirSync('privat', { recursive: true });
fs.writeFileSync(f, `VAPID_KEY='${JSON.stringify({ x, y, d })}'\nCRON_SECRET=${randomBytes(24).toString('hex')}\n`);
console.log(`Gespeichert in ${f}. Nicht veröffentlichen.`);
