# Vereins-App der Dart-Schützen Gomaringen

Web-App (PWA) für Termine, Aufstellungen, Mannschaften und das Brettle. Die Seite selbst liegt auf GitHub Pages, Daten und Logins liegen bei Supabase, E-Mails verschickt Brevo.

## Lokal ausprobieren
`npm install`, dann `npm run dev` und http://localhost:8740 öffnen. Anmeldung: `admin@test.de` / `admin-test-1`. Die Daten liegen nur im Arbeitsspeicher und sind nach dem Beenden weg. „Verschickte“ E-Mails stehen unter http://localhost:8740/dev/mails.

`npm test` prüft Brettle-Regeln, Fristen und Berechtigungen.

## Einrichtung (einmalig)
1. **Supabase:** Auf supabase.com ein Projekt anlegen, Region Frankfurt.
2. **Datenbank:** Im SQL-Editor nacheinander ausführen: `supabase/01_schema.sql`, `02_functions.sql`, `03_seed.sql` (vorher optional neu erzeugen, siehe unten), dann `privat/mitglieder.sql`.
3. **Registrierung sperren:** Authentication > Sign In / Providers > „Allow new users to sign up“ ausschalten.
4. **Erster Admin:** Authentication > Users > Add user (E-Mail und Passwort, „Auto Confirm“). Danach im SQL-Editor: `select app.bootstrap_admin('deine@mail.de', 'Bryan');`
   „Bryan“ hängt schon am Brettle, das Konto wird mit diesem Schild verknüpft.
5. **E-Mail:** Bei brevo.com ein Konto anlegen, Absenderadresse bestätigen, API-Schlüssel erstellen.
6. **Schlüssel erzeugen:** `node tools/schluessel.mjs`. Sie liegen danach in `privat/geheimnisse.env`. Gut aufheben: Mit neuen Schlüsseln müssten alle ihre Benachrichtigungen neu einschalten.
7. **Server-Funktionen:**
   ```
   npx supabase login
   npx supabase functions deploy --project-ref PROJEKT-ID
   npx supabase secrets set --project-ref PROJEKT-ID BREVO_API_KEY=... MAIL_FROM=... APP_URL=https://NAME.github.io/REPO/
   npx supabase secrets set --project-ref PROJEKT-ID --env-file privat/geheimnisse.env
   ```
8. **Zeitplan:** In `supabase/04_zeitplan.sql` die Projekt-ID und `CRON_SECRET` aus `privat/geheimnisse.env` einsetzen (nur im SQL-Editor, nicht in der Datei speichern) und ausführen. Das verschickt Erinnerungen und gleicht nachts mit dem DVOS ab.
9. **App verbinden:** In `js/config.js` die Projekt-URL und den *publishable* Schlüssel eintragen. Niemals den *secret*-Schlüssel.
10. **GitHub Pages:** Repository anlegen, hochladen, Settings > Pages > Branch `main`, Ordner `/`.
11. In der App unter Mehr > Einstellungen Impressum und Datenschutz eintragen.

## Neue Saison
Mehr > Einstellungen > Mannschaften: neuen DVOS-Link eintragen. Danach unter „Wiederkehrende Termine und Spielplan“ abgleichen.

Der nächtliche Abgleich lädt danach auch die neue Tabelle.

## Registrierung
Mitglieder registrieren sich selbst (Name, E-Mail, Link bestätigen, Passwort). Zugriff bekommen sie erst nach der Freischaltung unter Mehr > Mitglieder. Die freie Registrierung bei Supabase bleibt ausgeschaltet, weil die Funktion `konto` die Konten anlegt.

## Datensicherung
Mehr > Einstellungen > Datensicherung speichert alles in einer JSON-Datei. Sie enthält Namen und E-Mail-Adressen, also nie ins Repository legen.

Wiederherstellen (ersetzt **alle** Daten) im SQL-Editor: `select app.restore($sicherung$ HIER DEN GANZEN DATEIINHALT EINFÜGEN $sicherung$::jsonb);`
In einem neuen Supabase-Projekt müssen alle Mitglieder danach neu eingeladen werden, weil Passwörter nicht in der Sicherung sind.

## Startdaten auffrischen
Die beiden DVOS-Ligaseiten als HTML speichern und `node tools/seed.mjs liga47.html liga50.html JJJJ-MM-TT` ausführen (Datum = erstes Training).

## Aufbau
- `supabase/`: Tabellen, Regeln und Rechte (SQL) sowie die Server-Funktionen `konto`, `kalender`, `spielplan`, `nachrichten`
- `js/`, `css/`: Oberfläche ohne Build-Schritt
- `privat/`: Mitgliedernamen und Schlüssel, steht in `.gitignore` und darf nicht veröffentlicht werden
- `tools/`, `tests/`: Testserver, Tests und Erzeugung der Startdaten

Supabase pausiert kostenlose Projekte nach etwa einer Woche fast ohne Nutzung. Sie lassen sich im Dashboard wieder starten.
