-- Daily reminder at 09:00 India time (03:30 UTC).
-- 1) Dashboard > Database > Extensions: switch ON  pg_cron  and  pg_net.
-- 2) Replace YOUR_CRON_SECRET below with the same text you saved as the CRON_SECRET function secret.
select cron.schedule(
  'mfgnova-billing-reminders', '30 3 * * *',
  $$ select net.http_post(
       url := 'https://kfzglnanxrvhsqkismqj.supabase.co/functions/v1/billing-reminders',
       headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','YOUR_CRON_SECRET'),
       body := '{}'::jsonb) $$
);
