# MFGNOVA update: do these in order

## A. Database (Supabase > SQL Editor > New snippet, paste, Run)
1. supabase/06_activity_billing.sql   (activity log, bills, settings)
2. supabase/08_features.sql           (per-customer customization, owner bill details)
(07_schedule.sql is step C below - do it last.)

## B. Replace the app files
Unzip over your MFGNOVA folder, then `npx serve www`, Ctrl+F5.
Rebuild the .exe with `npm run win:build` when you are happy.

## C. Automatic bill emails (3 days before due)  - one time
1. Make a free account at resend.com. Create an API key (starts with re_).
   NOTE: without your own verified domain, Resend only delivers to the email you signed up with.
   Use that same email as your "reminder email" in MFGNOVA > Settings.
2. Supabase > Edge Functions > Deploy a new function > name: billing-reminders
   paste supabase/functions/billing-reminders/index.ts > Deploy.
   Open the function > Settings/Details > turn OFF "Verify JWT".
3. Supabase > Edge Functions > Secrets > add:
   RESEND_API_KEY = your re_ key
   CRON_SECRET    = any long random text (save it, you need it in step 5)
4. Supabase > Database > Extensions: switch ON pg_cron and pg_net.
5. SQL Editor: open supabase/07_schedule.sql, replace YOUR_CRON_SECRET with the CRON_SECRET text, Run.
6. In MFGNOVA > Settings: fill company details, reminder email, GST %, Save. Click "Send reminders now" to test.
