# Attribution

## Data the plugin reads at run time

- **iptv-org** (github.com/iptv-org/iptv, iptv-org/database, iptv-org/api): channel, feed, stream, logo, category,
  language and blocklist data. The Unlicense (public domain). Faraway follows iptv-org's blocklist and leaves out NSFW
  channels.
- **Radio Browser** (radio-browser.info): radio stations through its free, open API. Faraway sends a clear User-Agent
  and, unless switched off in Settings, reports a click for a station you play, as the project asks.
- **Programme guides** from epgshare01.online ("free EPG for legal use only"), open-epg.com (at most 20 downloads of a
  file a day) and i.mjh.nz, read on your Mac for personal viewing. The schedules belong to the broadcasters.

## In the plugin

- **fflate** 0.8.3 by Arjun Barrett (github.com/101arrowz/fflate), MIT licence: unpacks the gzipped guide files in
  JavaScript. `lib/vendor/fflate.js` is its UMD build, unchanged inside a small wrapper; its licence is in
  `lib/vendor/fflate-LICENSE`.
- From **Faraway** (our Android TV app, MIT, github.com/lennoxmeldrum/Faraway): the parts of the world, the countries'
  middles, capitals and time zones (`data/places.js`, `data/regions.js`, drawn from Natural Earth and the tz database,
  both public domain), the guide table built on the Mac (`data/guidemap.js`, from iptv-org's public-domain
  `guides.json` and our own name matching), the icon (`ui/icon.svg`), and the catalogue, guide and radio rules, ported
  from Kotlin to JavaScript (`lib/`).
- Country names and flags from iptv-org's countries list (public domain).

## Studied, not copied

- **IINA** (GPL-3.0) is the player the plugin runs in; its plugin API documentation (docs.iina.io, the
  `iina-plugin-definition` package) and source were read to learn how the plugin system behaves. No IINA code is in
  the plugin.
- famelack.com showed what the TV app should do. Faraway uses none of Famelack's code, wording, logo, look or lists,
  and isn't affiliated with Famelack LLC.
