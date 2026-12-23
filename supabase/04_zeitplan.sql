-- Zeitplan. Vorher PROJEKT-ID und CRON-GEHEIMNIS ersetzen (zweimal PROJEKT-ID).
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Alle 5 Minuten: Erinnerungen und liegengebliebene Nachrichten verschicken
select cron.schedule('nachrichten', '*/5 * * * *', $$
  select net.http_post(url := 'https://PROJEKT-ID.supabase.co/functions/v1/nachrichten',
    headers := '{"content-type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000) $$);

-- Jede Nacht um 3:17 Uhr UTC (4:17 Uhr Winterzeit, 5:17 Uhr Sommerzeit): Spielplan, Ergebnisse und Tabelle
select cron.schedule('dvos-abgleich', '17 3 * * *', $$
  select net.http_post(url := 'https://PROJEKT-ID.supabase.co/functions/v1/spielplan',
    headers := '{"content-type":"application/json","x-cron-secret":"CRON-GEHEIMNIS"}'::jsonb, body := '{"alle":true}'::jsonb, timeout_milliseconds := 60000) $$);
