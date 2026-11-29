# Additional regional sections and wider desktop maps
- [x] Add Webcams/Gallery tiles and Wissenswertes/Support pages with footer navigation. Five real 2026 photos imported, lightbox/next/close, support IBAN copy and all pages verified at 1557/390 px without overflow or browser errors; eight home-return tests pass.
- [x] Widen public desktop map pages to 1600 px and increase radar/satellite/wind height to viewport-bounded 640–1000 px; verified with real map data at 1557×1241 (1525×981 map), phone and WordPress unchanged; build OK.
- [x] Inspect https://www.oberthurgauerwetter.ch; copy existing TWINT image and bank reference, catalog 20 knowledge topics and ten webcam providers, retain working legacy archives/contact/impressum links. Full article text/illustrations and older photo/video archives are not migrated yet; links keep them available. Several original webcam image URLs return 404, so providers open externally rather than claiming live previews.
- [ ] Complete legacy archives and editable gallery/knowledge administration: awaiting the WordPress XML/media export for a complete structured import; this pass establishes navigation and first images only.
- [ ] Connect ongoing internal visitor statistics: snapshot 578668 from WordPress on 2026-11-29 is shown only behind existing admin login; current counter plugin/source is unknown. No new counting or public counter.

# Local forecast alignment
- [x] Replace positional styling with explicit hourly-part markers in the app-only scope; cadence-change labels no longer shift the time, icon, temperature or wind rows. Real Amriswil 00:00/03:00/06:00 forecast checked at 402/1557 px: all rows aligned, icons 36 px, no overflow or browser errors; build OK. WordPress styling unchanged.

# Situational radar outlook
- [x] Use minutes for approaching precipitation, confirmed end and dry coverage. An end requires ten continuously dry minutes; incomplete images never imply an end. All 27 tests pass; current Amriswil data show 30 dry minutes at 402×591 px without overflow or page errors. Wet scenarios verified with controlled samples, not a live precipitation event. Not published.

# Faster mobile location
- [x] Quick device position (WLAN/device cache ≤10 min), labelled last-place preview, direct municipality lookup bounded to 3 s. Six tests pass; real Horn lookup/readings, cached Amriswil → Horn, reload, manual selection during pending GPS, denied permission and desktop map/no geolocation verified at 390/1557 px. Physical phone speed not measured. Browser reported an existing satellite-preview hydration mismatch; unrelated satellite code unchanged. Not published.

# Station sums and chart fills
- [x] Default sums to temperature; add humidity and gust areas while retaining their separate scales. Real Amriswil data and sums-tab temperature start verified at 1557 px without browser errors; existing explicit metric selections preserved.

# Compact horizontal local forecast
- [x] App local forecast: compact horizontal day strip, night-blue surfaces and smaller hourly details. Real Amriswil forecast and tomorrow selection verified at 393/1557 px without overflow or browser errors; WordPress embeds have no app wrapper. Physical phone not tested.

# Night-blue timeline controls
- [x] Public filmstrips, day tabs, playback controls and settings match the night-blue tiles. Desktop (1557 px) and phone (390 px) checked with real map data: day switching, keyboard time navigation and settings work; no overflow or browser errors. Region/radar WordPress embeds retain their light styling. 16 radar and 8 home-return tests pass; preview build OK. Not published.

# Desktop preview unclickable
- [x] Server-loaded data now travels with the page, so the home page becomes clickable without waiting for any request. Checked in WebKit and Chromium at 1557 px with all server requests deliberately hanging: page interactive, region map visible, Windanimation tile opens. User's own Safari preview not re-checked.
- [x] Same rule checked on every page that waits for data: report page and ticker embed hydrate with hanging requests; the live readings page now shows its controls and «Messwerte werden geladen …» instead of a blank page; all other map pages already prefetch without waiting.

# Reliable desktop region map
- [x] Remove home map hydration/return gates; desktop media snapshot is immediate on route return. Real map and five forecast markers verified at 1557 px and in a 1200 px iframe; X returns to the exact tile position (0 px delta); 390 px phone mounts no map and has no overflow. Eight return tests pass; preview build OK. Physical Safari and the authenticated Lovable preview shell were not tested.

# Scrolling and desktop close
- [x] Allow vertical phone scrolling over the hourly preview; desktop X uses a 180 ms root fade and defers region-map initialization/resize tracking until it finishes. Six tests pass; real forecast at 390 px supports vertical (180 px) and horizontal (252 px) touch gestures and opens/closes the same place. At 1557 px X returns to the exact tile position, no map mounts during the fade, no page errors; preview build OK. Not checked on a physical phone.

# Region map desktop only, dark frame
- [x] Phone home no longer shows the region symbol map (link under «Mehr Wetter» stays); desktop map frame is night blue like the tiles. Checked at 1557 and 390 px: desktop map, search and level bottom edges intact, phone loads no map, no overflow or page errors. Not checked on a physical phone.

# Blue detail pages and ticker tile
- [x] Opened detail pages use the website blue with night-blue controls and white text instead of a white page; the ticker is a tile among the product tiles (desktop and phone) and opens its own page. Checked at 1557 and 390 px: all eleven detail pages render without page errors, ticker tile opens /ticker and X returns to the same position, right column ends level with the region map, no overflow. Ticker seen only in standby (no post in 24 h); timeline strips under radar/wind/satellite and the local forecast sheet stay light.

# Home: map, ticker, return position
- [x] Phone home also shows the normal interactive region map and the ticker; desktop tile images use 1.5 so the warning map is fully visible; closing a tile (X) returns to the place it was opened. Checked at 1557 and 390 px: map and ticker visible, tile returns to the same position, direct open + X lands at top, no overflow; 4 tests pass. Not checked on a physical phone.

# Separate desktop home
- [x] Desktop (lg+) home: region symbol map left, raised radar + report preview + ticker right, six product tiles below; phone layout unchanged. Checked at 1557/1100/390 px: map and markers render, radar opens and closes home, no overflow; phone loads no map or ticker. Ticker seen only in standby (no post in 24 h).

# Radar point outlook
- [x] Add native-pixel dry-area fallback only for absent nowcasts (100 km/h approach plus image age, bounded by image edges). 18 tests pass; real Amriswil shows «Voraussichtlich 30 Min. trocken» at 1557/390 px, no overflow or browser errors, preview build OK; embeds unchanged.
- [x] Show dry / rain / sleet / snow and approximate arrival minutes below the home symbol using native radar nowcast frames; nine tests pass. Real Amriswil input checked on desktop/phone: current data provide only the measurement, so the UI correctly reports unavailable; no false dry claim, no overflow or browser errors.
- [ ] Verify live precipitation arrival: waiting for a real precipitation event with complete nowcast data; rain/sleet/snow arrival minutes are tested. Live dry fallback is verified above.

# Compact location and precipitation outlook
- [x] Group location and temperature with a small gap; show local rain/snow/dry outlook below the current symbol without loading radar frames or changing embeds.
- [x] Ten trend/hour-selection tests pass; real Horn and Amriswil forecasts checked at 1557/390/320 px, temperature 4 px below place, outlook visible without overflow or browser errors; preview build OK. Rain/snow branches covered by unit tests, current live outlook is dry.

# Local hourly overview and app launch
- [x] Show upcoming local forecast hours below the temperature and open the same place's full symbol forecast with X home return.
- [x] Start the main installed weather app on home and return home when reopened; preserve browser deep links, admin and existing embeds. Manifest identity retained for existing installations.
- [x] Verify real Horn/Amriswil forecasts, place selection and detail/X navigation at desktop/390 px without overflow or page errors; seven tests pass, build OK. Standalone visibility/resume tested through browser simulation, not a physically installed phone app; publication remains separate.

# Tile arrangement planning mask
- [x] Add a separate visual planning mask at /admin/anordnung with independent phone/desktop layouts, ordering, widths, visibility, local saving and JSON draft exchange; three tests pass, real move/resize/hide/save/reload/export/import and home return verified at 1557/390/320 px without browser errors or overflow. Public home and existing embeds unchanged; drafts are device-local, not published.

# Mobile weather overview and editorial report
- [x] Refine the blue regional overview and focused product pages with visible return navigation; integrate temperature, daily gust and rain selections without an external jump. Nine real stations and all five selections checked at 320/402/768/1440 px, radar/wind/warnings/report and home return verified, no overflow or runtime errors; 14 station and 3 report tests pass, preview build OK. Publication and WordPress remain unchanged.
- [x] Replace the start page with lightweight product tiles and nearest-station readings; verified at 320/390/768/1440 px, geolocation selects Horn, no overflow or iframes, radar opens its live map. Preview images total about 44 KB.
- [x] Add public report summary/detail and password-protected smartphone publishing; real admin login, incorrect password rejection, publish, update, reload and public summary/detail readback verified. Test report removed; 3 overview/report tests and 14 station tests pass; preview build OK.
- [ ] Make the new overview live: publish the app; WordPress itself has not been changed.

# Ticker widget entry limit
- [x] Sidebar widget shows only the three newest messages, then «weitere …» / «schliessen»; two tests pass, collapsed and expanded verified in the browser at phone width (329 px → 578 px), banner unchanged.

# Fine forecast snow contours
- [x] Generate source-sampled 840×400 terrain and use it in forecast PNGs, preserving phase gates, colors and native rainfall texture; 47 Python and 31 radar tests pass. Live existing radar checked without errors; generated fine-terrain test PNG decoded in the real map at desktop/390 px without overflow (controlled test imagery, not live forecast verification).
- [ ] Verify new live forecast imagery: requires source synchronization and a successful model ingest.

# WordPress ticker sizing
- [x] Add persistent admin on/off for automatic radar thunderstorm warnings; four tests pass, signed-in toggle/reload/restoration and mobile verified. Existing warnings expire normally; manual warnings unchanged.
- [x] Replace fragile inline resize scripts with a shared external file and late-load handshake; make standby compact and keep the full info/message visible as content grows and shrinks. Admin snippets now use the external script; standby preview stays visible.
- [x] Verify generated WordPress snippets at 320/375/402 px and 320 px desktop sidebar: standby 68–90 px, full info 188–253 px, returning to the original height; 28 regression tests pass. An expired database-backed test post read back through both embeds with two real station cards, then was removed; isolated component checks with the same input confirm attachment lazy loading and grow/shrink without runtime errors. Signed-in admin remains unverified without a valid admin session (existing blocker below).
- [ ] Activate on the WordPress site: publish the app and replace both existing embed codes in WordPress; the external site still contains the old broken inline script.

# Ticker link destinations
- [x] Correct every catalog destination: matching WordPress pages when available, otherwise the selected interactive map with its parameters; all 33 products resolve to 28 HTTP-200 destinations without redirects, and 36 regression tests pass. A real temporary five-card post read back through the public widget/banner, its radar link opened the correct WordPress page, and mobile has no overflow or runtime errors; temporary post removed. Snow 72 h and maximum gust selection verified with real data. Signed-in admin verification remains blocked by the rejected available admin credential, as recorded below.

# Satellite portrait framing
- [x] Fit the entire Swiss outline to the actual satellite-map container on phones and resize; four framing tests pass, and real imagery verified at 375/402 px, landscape and desktop, with both embeds and Europe/Switzerland switching. Desktop stays at zoom 7; no cropped Swiss bounds, horizontal overflow or runtime errors. Remove tile layers before clearing their listeners to keep resize and region changes stable.

# Reader photo notifications
- [x] Add password-protected device opt-in, disable and test controls, and delivery attempts after successful reader photo submission; preserve weather-warning subscriptions. Seven tests pass; unauthorized registration rejected; real photo accepted, read back in admin and removed; mobile has no overflow.
- [ ] Verify actual push receipt on a real device: automated Chromium denies push registration; activate on the published admin page and use Test senden.

# Additional ticker station maps
- [x] Add current temperatures, today's strongest gusts and daily precipitation using the existing regional station map; nine real station readings verified in all five views at desktop/mobile sizes, no controls or browser errors, 16 tests pass. Existing WordPress live map stays unchanged.

# Ticker station temperature coverage
- [x] Include Sitterdorf-Bischofszell and Güttingen on both daily extreme temperature maps; real Weather Hub daily readings verified, all nine live-map pills visible without overlap or controls at desktop and mobile sizes, WordPress live overview unchanged. Fourteen tests pass; no browser errors.

# Precipitation sums usability
- [x] Restore identical regional framing for rain and snow; map-only previews fit Oberthurgau, Lake Constance and Alpstein at desktop/mobile ticker sizes, without headers or buttons and with a retained color scale. Sixteen tests pass; all six local map types checked without buttons and a real public ticker post opens its attached map without runtime errors.
- [x] Local ticker map previews use same-origin map-only embeds; seven catalog tests preserve all 16 sum selections, and live sum/wind/radar/region/warning/satellite views checked without toolbars.
- [x] Verify a visitor post with an attached map: public ticker opens its selected map successfully.
- [ ] Verify the signed-in ticker selection: available admin credential was previously rejected; requires a valid admin session.
- [ ] Make external Weather Hub and Amriswil product previews map-only: their pages require changes in the originating projects; read-only snapshots cannot be modified here.
- [x] Apply the shared DEM to past model-fallback snow for 12/24/48/72 h; measured snow unchanged. 13 tests pass; live 72 h model fallback follows alpine relief, mobile/desktop switching has no runtime errors or overflow.
- [x] Separate period and precipitation selection into two rows, with time windows directly above the map and an independent download icon; live mobile/desktop switching checked, no overflow or browser errors.
- [x] Increase accumulation overlay resolution (option A only): live past image 2070 px, forecast 1995 px; desktop/mobile checked, no browser errors, five interpolation tests pass. Classes and opacity unchanged.
- [x] Show valid zero and trace snow amounts; missing model hours remain unavailable. Retain smooth contours, reduce rendering work, bound upstream requests and add managed background refresh; 19 tests pass.
- [x] Add icon controls, distinguish past/future headers, and include alpine snow areas in snow framing; desktop/mobile interactions checked with live data, no browser errors or horizontal overflow.

# Freezing rain terrain restriction
- [x] Restrict freezing rain to lowland model points and DEM pixels in measurement, nowcast and forecast; 20 tests pass, including the inclusive 800 m boundary, normal-phase fallback and an actual generated forecast PNG with the committed DEM.
- [ ] Verify newly published phase images: awaiting source synchronization and successful radar/model ingestion.

# Symbol forecast refresh
- [x] Select the latest available hourly MeteoSwiss asset per parameter instead of the first daily asset; four regression tests pass and live STAC selects the 06:00 UTC run for hourly/daily symbols and temperature.
- [ ] Verify the updated published forecast: awaiting GitHub source synchronization and a successful ingestion using the corrected script; no live workflow was triggered.

# Embed source attribution
- [x] Consolidate duplicate footers and attribute Oberthurgauer Wetter as publisher, data partners separately, with necessary map credits retained. Browser checks cover local forecast (compact/detail), radar, wind, warnings, sums (rain/snow), satellite, widgets and combined embed; one visible footer, no duplicate Leaflet boxes or browser errors, mobile text fits.

# Radar forecast reliability
- [x] Extend nowcast to 75 minutes with a smooth intensity fade from minute 60 to 75, including fallback measurement PNGs; model reality check unchanged. 29 timeline/rendering-logic tests and seven tendency tests pass; actual 12:55 radar source produces a tail through 14:10, visibly attenuated at 14:05 and clear at 14:10; playback runs without browser errors. Full Python publication suite remains unavailable locally because h5py is not installed (ingest code unchanged).
- [x] Add motion-aligned 15–20-minute observed intensity tendencies for five-minute nowcast PNGs; bounded local growth/decay, damped leads, exact measurement matching, and safe publication. Ten Python and 21 timeline/image-selection tests pass; live radar playback has no runtime errors.
- [ ] Verify observed intensity evolution on the live map: waiting for GitHub source synchronization and a successful radar ingest producing the new tendency PNGs; published frontend also needs republishing. Model forecasts and phase rules remain unchanged.
- [x] Fix and verify the nowcast hour-boundary gap with delayed measurements; 20 regression tests pass and live map advances through five-minute nowcast frames without runtime errors.
- [x] Tune and verify radar playback: 220 ms steps, 50 ms transitions, orientation and loop pauses; browser playback, loop and drag/restart checked, five timing tests pass.
- [x] Safely publish forecast images and retain previous images during interrupted runs.
- [x] Shorten batch pauses and extend workflow timeout, preserving grid resolution.
- [x] Reject missing images instead of displaying artificial dry frames.
- [x] Run regression tests and verify the forecast map.
- [ ] Verify a complete live ingest with the new version: waiting for GitHub source synchronization and a subsequent successful run.
- [x] Strengthen stationary forecast-edge texture and retain it in map sampling; 26 tests pass and real forecast view checked on desktop/mobile. Stronger generated texture awaits the next successful live ingest above.

# Map orientation labels
- [x] Supplement the German side of the map (Lake Constance, Allgäu, Upper Swabia, High Rhine) with Ravensburg, Friedrichshafen, Wangen, Isny, Kempten, Memmingen, Biberach, Sigmaringen, Pfullendorf, Stockach, Waldshut and Freiburg i. Br., plus Feldberg as a peak; radar map checked in the browser — 39 of 42 names shown, no overlaps.
- [x] Keep only genuinely larger German cities on the map (Freiburg i. Br., Ulm, Ravensburg, Kempten, Friedrichshafen, Memmingen, Singen); small spa and district towns removed.
- [x] Add Ottenberg (680 m, Weinfelden) to the peaks as a regional orientation point; it needed a small label offset to clear Frauenfeld and Romanshorn at the standard zoom — six declutter tests pass and the radar map was checked in the browser.
# Unified editorial tool
- [x] One hub at /admin with a single login and tabs for ticker, weather report, warnings and tools; old admin addresses open the same hub on their tab. Browser-checked on desktop and phone: login, all four tabs, draft kept across tabs, old addresses without a new login, no errors or overflow.
- [ ] News as separate posts: not built yet; needs the user's decision on where news appears publicly.

## Structured weather report
- [x] Home tile: title, author photo and name, whole tile opens the report (heading "Wetterbericht" like the other tiles; no "Aus der Wetterredaktion" line, no symbol, no summary)
- [x] Report page: header, Allgemeine Lage with pressure map, forecast, outlook days, trend
- [x] Editor with weekday choice or free text
- [ ] Pressure map appears once the GitHub workflow has published it to R2 (first run after the code reaches GitHub)
