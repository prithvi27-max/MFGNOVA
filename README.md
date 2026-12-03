# MFGNOVA

1. Supabase SQL Editor: run supabase/01, 02, then 03_team.sql (01 and 02 already done).
2. Supabase > Edge Functions > Deploy a new function > name `admin-users` > paste supabase/functions/admin-users/index.ts > Deploy.
3. Open www/index.html through any web server (e.g. `npx serve www`, or GitHub Pages) and sign in with your head-admin login.

## Windows app
    npm install
    npm run win          # test window
    npm run win:build    # installer in dist\MFGNOVA Setup 1.0.0.exe
Build from a folder that is NOT inside OneDrive (e.g. C:\MFGNOVA).

## Android app
    npm install
    npm run cap:add      # once
    npm run cap:sync     # after every change to www
    npm run cap:open     # opens Android Studio -> Build > Build APK(s)
Icon: in Android Studio right-click app > New > Image Asset > pick build/icon.png.
