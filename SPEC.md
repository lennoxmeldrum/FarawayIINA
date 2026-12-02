# Faraway for IINA: plan, spec and build notes

Free live TV and radio from around the world inside IINA on the Mac: parts of the world, then countries, then
channels with what's on now and next, a guide grid per country, favourites, Up and Down to change channel, search,
Surprise me and radio. A plugin version of Faraway, our Android TV app (`~/Desktop/Apps/Faraway`).

Status: **1.0.0, built 2 December 2026**, installed in IINA 1.5.2 on this Mac. Private repo
github.com/lennoxmeldrum/FarawayIINA. Not submitted to IINA's plugin store (that needs the user's OK and a public
repo). See "Build notes" for what was tested.

## Why a plugin, and why IINA

The user asked (2 December 2026) to look at IINA alongside a GitHub survey. IINA is already free and open source
(GPL-3.0), so there's no alternative to make; the opening is its plugin system and its new plugin store (1.5.0, about
50 community plugins). IINA plays streams with mpv, which handles what Apple's player can't (MPEG-TS over HTTP, odd
HLS, streams that need a Referer or User-Agent), so it's a good home for world TV. The user: "IINA: Install and build
Faraway into it".

## Where it lives

Its own repo, `~/Desktop/Apps/FarawayIINA`, not a folder in Faraway's: IINA installs and updates a plugin from a GitHub
repo whose root *is* the plugin (`Info.json` at the top, `ghRepo`/`ghVersion` for updates), so a subfolder of the
Kotlin repo could never be installed by URL or listed in the store. It also keeps the JavaScript apart from Faraway's
Gradle build. What the two share is copied in by `tools/sync-faraway-data.sh`: the parts of the world, the countries
(`data/places.js`, `data/regions.js`) and the guide table built on the Mac (`data/guidemap.js`).

## What it does

As in Faraway on the TV (its SPEC.md has the reasoning behind each rule), adapted to a Mac window and a mouse:

- **Parts of the world**: Whole world and the same twelve as HD Music's radio and Faraway, each with its channel and
  country counts and the flags of its biggest countries. Then the part's countries (flag, name, channels, the time
  there), then a country's page.
- **A country**: Channels | Guide. Categories (from iptv-org) filter. Each channel: logo (white logos get a dark card),
  name, quality, Part-time and Locked marks, "No answer" for channels that didn't answer a quick check (moved to the
  end, dimmed), what's on now with a progress bar, and next. The guide grid: channels with a guide first, half hours
  across, the red line at now, the programme under the pointer described above the grid.
- **Watching**: a click plays the channel in a Faraway player window (an IINA window the plugin owns). Up and Down
  change channel through the list it came from (a country, a category, favourites or search results); Page Up and
  Page Down too; ⌘↑, ⌘↓ and ⌘I (what's on) in the Plugin menu. Each change shows a banner over the picture: logo,
  name, flag, the country's time, quality, "4 of 106 in Vietnam", Now with times, progress and minutes left, and
  Next. Outside Faraway's window, Up and Down stay IINA's volume keys.
- **The Faraway tab in IINA's sidebar** (opened the first time a channel plays): the channel, its country and time,
  quality, its place in the list, Live / Tuning in / Not on air, a CC switch when the stream has captions, and two
  tabs: What's on (now with description and minutes left, next, today and tonight) and Channels (the list with what's
  on, click to watch). Previous / Next / Try again / Faraway buttons. In other players the tab offers Open Faraway and
  Surprise me.
- **Streams that fail**: a channel's streams (up to six, best first by Faraway's rules) are loaded as one mpv playlist,
  each with its own Referer and User-Agent, ending in a dark picture. A stream that fails, or shows nothing for 15
  seconds, gives way to the next; when the dark picture is reached, "Not on air right now" with Try again and Next
  channel, and the channel is marked as not answering. A stream that drops while playing falls to the next one the
  same way. Surprise me tries up to five channels before saying so.
- **Captions**: off unless Settings says otherwise (many streams mark theirs as on); the sidebar's CC switch for one
  channel.
- **Favourites**: stars on channels, stations and countries. Channels as cards with flag, local time, now and next;
  their own guide grid; radio favourites; recently watched (20).
- **Radio** (Radio Browser): the same parts of the world with station counts, a country's stations most listened first
  (up to 400) with genre filters, a station plays in the Faraway player with a card over the picture (logo, name,
  country and time, genres, the song it announces from its ICY titles, moving bars while it plays), the song also in
  the sidebar and the Faraway window, a sleep timer (15, 30, 60, 90 minutes) that fades out and pauses. Plays are reported
  to Radio Browser unless switched off.
- **Search**: places (names and capitals, accents folded), channels (names and alternative names), programmes on now
  or later, and radio stations.
- **Surprise me**: a random channel that answered lately (or that plays everywhere all day), weighted toward countries
  you haven't watched.
- **The bar of what's playing** at the bottom of the Faraway window: logo, name, Tuning in / Playing / Not on air (or
  the song), Previous, Next, Stop.
- **Settings** (in the window and in IINA's plugin preferences): captions, show locked channels, show part-time
  channels, Radio Browser clicks, open Faraway when IINA starts, refresh now, and where everything comes from.
- Light and dark: the window and sidebar follow IINA's appearance; the banner is always dark glass over the picture.

## Data (the same sources as Faraway)

- **Channels**: iptv-org's API lists (channels, feeds, streams, logos, blocklist, categories, languages; 26 MB),
  downloaded on the first start and once a day, built into a 4 MB catalogue (`@data/catalog.json`) with Faraway's
  rules: blocklist and NSFW out, closed channels out, feeds that only add a quality joined, feeds for other countries
  listed there, streams ordered (no DRM, everywhere, all day, 1080p first). About 11,270 channels in 188 countries.
- **Guides**: epgshare01 (VN1, SG1, ALJAZEERA1 always; each opened or favourite country's file), open-epg's Vietnam
  file, and i.mjh.nz's Pluto, Samsung and Plex files that carry the countries' channels. **VN1's times are labelled
  -0600 but are Vietnam clock times: read as +0700** (as labelled, if it's ever fixed). Matching: Faraway's Mac-built
  table first, then iptv-org ids, then names (folded, quality words out), then a looser name. Each file's programmes
  from 3 hours ago to 30 hours ahead are kept in `@data/guide-<source>.json`, so the guide shows at once on the next
  start. Files are fetched again after 8 hours (epgshare01), 6 (i.mjh.nz) or 20 (open-epg, which allows 20 a day).
- **Radio**: Radio Browser (`all.api.radio-browser.info`), with a clear User-Agent.
- **Health**: the first 2 KB of a channel's first three streams, four at a time, when its country opens; remembered
  for 6 hours. Playing counts too.
- Network failures are retried 15 s, 30 s, 1 and 2 minutes, then every 5 minutes (our rule). A plugin can't watch the
  Mac's connection, so the retries stand in for "wait for the Wi-Fi".

## How it's built

- `Info.json`: name, identifier `com.lennoxmeldrum.faraway`, main entry `main.js`, global entry `global.js`, sidebar
  tab "Faraway", preferences page `prefs.html`, permissions (network-request, video-overlay, file-system),
  allowed domains `*` (streams come from anywhere).
- `global.js`, the **global entry** (one per IINA): the catalogue, guide, radio, health, favourites and recents
  (`@data/library.json`), the Faraway window (a standalone window with `ui/window.html`), the Plugin menu (Open
  Faraway ⌥⌘T, Surprise Me), and the Faraway player, made with `global.createPlayerInstance({ label: "faraway" })`.
- `main.js`, the **main entry** (one per IINA player): in the Faraway player it plays (mpv `loadfile` with per-file
  options), handles Up/Down (`input.onKeyDown`, high priority), shows the banner and Not on air (`overlay`,
  `ui/overlay.html`) and the sidebar (`ui/sidebar.html`). It knows it's the Faraway player by `global.getLabel()`.
- `lib/`: plain CommonJS, loaded by IINA's `require()` and by Node's tests: `names.js`, `catalog.js`, `xmltv.js`,
  `guide.js`, `radio.js` (ports of Faraway's `core`), and `vendor/fflate.js` (MIT) to unpack the gzipped guides.
- `ui/`: the three web views, sharing `common.css` (Faraway's colours: night, teal, amber; a paper version for light)
  and `common.js` (messages, times, logos with the white-logo check, icons drawn for Faraway).

## What we learned about IINA's plugin system (1.5.2)

- `loadFile()` on a standalone window, sidebar or overlay **clears every `onMessage` handler registered before it**.
  Register handlers after loading.
- The **overlay** is created hidden and is marked loaded only on the next turn of the main queue after `loadFile()`;
  until then `overlay.onMessage()`, `show()` and `postMessage()` are silently ignored, and a hidden web view doesn't
  load its page. Faraway attaches the overlay's handlers, shows it and says hello 300 ms after loading; the page
  answers "ready". (The overlay is transparent and lets clicks through unless `setClickable(true)`.)
- WebKit stops painting the web views of a window that's completely covered (the Faraway window is bigger than the
  player), so window captures of a covered player show an empty sidebar and no banner. In test runs the player
  floats (`core.window.ontop`) and plays muted; in normal use it's only a picture of a hidden window.
- WebKit doesn't run CSS transitions in IINA's overlay page (it counts as hidden), and neither `core.window.sidebar`
  nor the page-visibility API reports a plugin's sidebar tab. The banner shows and hides without a fade; the overlay
  makes room for the sidebar from the plugin's own record of opening it.
- IINA's "resume playback" saves settings per file and puts them back: a per-file `aid=no` on the dark picture came
  back and stuck to the next station, which then loaded with no audio track and failed ("No video or audio streams
  selected"). Every entry now loads with `aid=auto` and `resume-playback=no`.
- After a stream fails, mpv can leave the last channel's frame on screen even while it shows the dark picture, so
  the overlay draws its own dark backdrop behind "Not on air" and the radio card.
- A player whose first file is audio only opens in IINA's music mode (its mini player, which shows the Faraway tab);
  a station played in a window already showing TV stays in that window with the radio card.
- IINA's sidebar is see-through glass over the picture in both themes, so a page with plain text is unreadable over a
  bright or dark picture: the sidebar page brings its own panel colour.
- Messages between the global entry and a player are delivered synchronously into the other plugin instance's
  JavaScriptCore VM. A reply sent straight back re-enters the first VM mid-call, and **IINA crashes** in JSC's garbage
  collector (`Heap::requestCollection`, EXC_BREAKPOINT) when a collection happens there. Every cross-instance message
  is sent from a fresh `setTimeout`.
- Messages to a web view are pasted into a JavaScript template literal (`String.raw\`…\``): a backtick or `${` in the
  data breaks it. Faraway sends one JSON string with `` ` `` and `$` escaped as ``` and `$`.
- From a web view, `iina.postMessage(name, data)` with a plain string is treated as raw text if it starts and ends with
  a quote; send objects.
- When the first file of a player fails to open, IINA closes the window and shows "Cannot open file"; when a stream
  ends, it closes the window too. Faraway never lets mpv go idle: each channel's playlist ends in a dark picture shown
  for ever (`image-display-duration=inf`).
- mpv refuses `av://lavfi:` sources from a playlist file ("No protocol handler"), so the dark picture is a tiny PPM
  (a text image format) the plugin writes to `@tmp`; IINA's file API writes text easily, bytes one call per byte.
- IINA sizes a new window to its first picture; the plugin sets the Faraway player to 1024 wide, centred, while it's
  still small.
- `utils.exec` gives child processes an empty environment (only `LC_ALL`), and resolves on a background-priority
  queue: on a busy Mac a `gunzip` result came back almost two minutes later. Faraway unpacks guides in JavaScript
  (fflate), in slices on the main thread, so IINA stays responsive.
- `setTimeout` runs on the main thread (a `Timer` in the default run-loop mode); `http` promises resolve on a
  background thread. Heavy work that holds the global VM blocks the main thread whenever IINA calls into it, so big
  jobs are cut into slices of about 25 ms.
- IINA's `require()` keeps a stack of the files being loaded and doesn't pop it when a file can't be read, so one
  failed `require` breaks every relative `require` after it. (fflate's Node worker check asked for `worker_threads`;
  the vendor wrapper hides `require` from it.)
- Only five first-level Plugin menu items are shown per plugin (global and main together).
- `global.postMessage` from a player reaches the global entry in every player (managed or not); a player made by
  `createPlayerInstance` is found by the number it returns.
- IINA keeps a plugin's data in `~/Library/Application Support/com.colliderli.iina/plugins/.data/<id>/` and its
  settings in `.../plugins/.preferences/<id>.plist`; `@tmp` is `$TMPDIR/iina-<id>`. A plugin is on when
  `PluginEnabled.<id>` is true in IINA's defaults. Logs: turn on IINA's logging (Settings › Advanced) and read
  `~/Library/Logs/com.colliderli.iina/<session>/iina.log`.

## Testing

- `node --test` with `FARAWAY_DATA` pointing at real copies of the lists and guides: the catalogue (11,269
  channels; Vietnam 106 with VTV2 before VTV10), VN1 read with the +0700 fix (78 of Vietnam's 106 channels with
  something on now), the UK's 23 MB guide in slices, and an i.mjh.nz file through the Mac-built table.
- `tools/snapshots.sh light|dark` walks every screen in one IINA session (test switches in `global.js`) and saves the
  windows to `docs/screenshots`; `tools/snapshots.sh --clean` clears the test favourites afterwards.

## Build notes (2 December 2026)

**IINA**: 1.5.2 installed with Homebrew's cask (`brew install --cask iina`), after checking that the cask downloads
from dl.iina.io with the same SHA-256 as the official GitHub release v1.5.2
(`59f72c0c…7134b17`); notarized, Developer ID of IINA's developer. It updates itself (Sparkle).

**Tested in IINA on this Mac** (macOS 27, Apple Silicon), driven by `tools/snapshots.sh` with no clicks, while the
Mac was very busy (load average 400 to 1,000 from other work), so IINA was slow to start but everything ran:

- The catalogue: 11,269 channels in 188 countries from iptv-org's lists, rebuilt in IINA and saved (4 MB).
- Parts of the world with counts and flags; South-East Asia's countries with their time; Vietnam's page (106
  channels, 87 with a guide), categories, real logos, white logos on a dark card (ABC News), what's on now with a
  progress bar and next.
- Vietnam's guide grid, 8 pm to 10:30 pm, with the red line at now. **VN1's fix checked against the picture**: at
  8:37 pm VTV1 was showing the national foreign-information awards ceremony, which the guide listed for 8:00 to 9:00
  pm; VTV4 carried the same ceremony, also as listed.
- Search for "news" (channels, with their marks), Radio's parts of the world (68,000 stations in 233 countries),
  Vietnam's stations, Settings.
- Favourites: VTV1, VTV4, NHK World-Japan, France 24 · English, NBC News NOW and CNA with local times and now/next
  (NHK, France 24 and CNA from SG1; NBC News NOW from i.mjh.nz once the US was asked for), and their own guide grid.
- **Watching**: VTV1 played in a Faraway player window. Its first stream (dethich.pw) didn't open; mpv went on to the
  next one by itself, with no IINA alert. The sidebar showed the channel, "Live", now (22 minutes left), next and the
  evening's programmes. The window was set to 1024×576, centred.
- Next channel (the window's ⏭, the same as Down in the player): VTV1 → VTV4, "75 of 106 · Vietnam", the guide
  following. The sidebar's Channels list with what's on, scrolled to the current channel.
- **Not on air**: Lao SV TV (its only stream gives 404): the stream failed, the dark picture came up, the sidebar said
  "Not on air right now" with Try again; IINA kept the window open and showed no alert.
- Radio: Vietnam's most listened station (RFI Tiếng Việt, MP3 64 kbps) played in the Faraway player, "1 of 36".
- The bar of what's playing in the Faraway window ("VTV1 · Playing").
- The banner over the picture after a channel change (VTV7: flag, local time, 720p, "74 of 106 in Vietnam", Now with
  progress and minutes left, Next), beside the sidebar; "Not on air" with Try again and Next channel on the dark
  backdrop; the radio card (RFI Tiếng Việt playing, "The station doesn't say what's playing"); a radio-only player in
  IINA's music mode.
- Surprise me: France 24 · English, playing, with its guide from SG1.
- All of it in light and dark (`docs/screenshots/*-light.png`, `*-dark.png`), driven by `tools/snapshots.sh`.

Bugs found and fixed while testing: IINA crashing on synchronous replies between the global and player scripts; web
view handlers wiped by `loadFile()`; the overlay's handlers ignored before IINA marked it loaded; the banner's fade
never running; the sidebar's text unreadable over the picture; a station failing after the dark picture's settings
were resumed; guides unpacked minutes late by `utils.exec`; IINA closing the window on a dead stream.

Capturing windows on a very busy Mac was itself flaky: WebKit stops painting a window that's completely covered or
when the display sleeps, which leaves the sidebar and overlay blank in a capture. The test mode floats the player
for that reason; a picture taken while the display slept is just an old frame.

**Not tested yet**: Up and Down pressed on the keyboard (the same code path as the window's buttons, but the key
handling itself wasn't pressed, since that needs computer use); clicks in the windows (everything was driven through
the test switches, which call the same functions the clicks do); a song title from a station that sends one; the
sleep timer running out; the captions switch on a stream with captions; the daily catalogue refresh (the first runs
a day after this one); the guide's three-hourly refresh; the sidebar closed by hand (the overlay keeps its room for
it); light and dark switching while IINA runs; a Mac with another language or 24-hour time; an Intel Mac. Stopping
the player and playing again (a new player window) was tested.
