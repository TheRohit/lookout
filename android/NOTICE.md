# Third-party notices

lookout for Android bundles the assets and libraries below. The project's own code is MIT
licensed; see `../LICENSE`.

## Inter

The app bundles the Inter typeface at `app/src/main/res/font/inter.ttf`.

Copyright 2020 The Inter Project Authors (https://github.com/rsms/inter)

Inter is licensed under the SIL Open Font License, Version 1.1. The complete licence text ships
in the app as `app/src/main/res/raw/inter_license.txt` and is available at
https://scripts.sil.org/OFL.

## Brand marks

The app uses the same brand marks as the web dashboard, copied from `router/www/icons.js` by
`tools/extract_brand_assets.py`.

- The 88 Simple Icons paths in `res/drawable/brand_*.xml` come from Simple Icons 16.39.0, which
  is released under CC0 1.0. The remaining `brand_google_g.xml` mark is the hand-authored Google
  "G" used only to label Google services.
- The 38 `res/drawable/brandimg_*.png` images are the sites' own favicons embedded in the web
  dashboard's icon set. They are trademarks of their respective owners, are not CC0, and are not
  covered by lookout's MIT licence. They are used only to identify the corresponding app, service,
  or device, exactly as the web dashboard uses them. Remove or replace them if you redistribute
  the app in a context that does not permit that use.

## Map data

The dot-matrix land outline and country centres in the map are derived from Natural Earth, which
is in the public domain. IP geolocation on the router comes from DB-IP Lite (CC BY 4.0, "IP
Geolocation by DB-IP"); the app does not bundle or redistribute the router's location table.

## Libraries

The app uses AndroidX and Jetpack Compose, Kotlin, kotlinx.coroutines, kotlinx.serialization, and
OkHttp. Those libraries are licensed under the Apache License 2.0; their notices are available in
their respective source distributions. No analytics, crash-reporting, or advertising SDK is
included.