# Faraway for IINA

Free live TV and radio from around the world, inside [IINA](https://iina.io), the open-source video player for the
Mac. Pick a part of the world, then a country, then a channel, and see what's on now and next. It's a plugin version
of [Faraway](https://github.com/lennoxmeldrum/Faraway), our Android TV app, with the same channels, guides and parts of
the world.

Faraway is an open-source plugin inspired by famelack.com, **not affiliated with Famelack or with IINA**. It hosts
nothing: every stream plays straight from its source, in IINA's own player (mpv), which plays streams that Apple's
player can't.

## What it does

- **The Faraway window** (IINA's Plugin menu › Faraway › Open Faraway, ⌥⌘T): the twelve parts of the world (as in HD
  Music's radio, plus Whole world), each part's countries with their local time, and each country's channels with
  logo, quality, what's on now (with a progress bar) and next. Categories filter the list; channels that don't answer
  go to the end, dimmed.
- **A guide grid** for each country (Channels | Guide): channels down, half hours across, the red line at now. Point at
  a programme to read about it, click to watch.
- **Favourites**: a star on any channel, station or country. Favourites has your channels with now and next, your own
  guide grid of them, your radio stations and what you watched lately.
- **Watching**: channels play in a Faraway window of IINA's. **Up and Down change channel** (Page Up and Page Down too;
  ⌘↑ and ⌘↓ in the Plugin menu) through the list you picked from, with a banner of what's on. The **Faraway tab in
  IINA's sidebar** has now and next, today's guide for the channel and the channel list. Subtitles and captions start
  off unless Settings says otherwise; the sidebar's CC switch turns them on for one channel.
- **When a channel won't play**, its other streams are tried one after another, quietly; if none answers, "Not on air
  right now" with Try again and Next channel. IINA's own "Cannot open" alert never shows.
- **Radio** from Radio Browser: the same parts of the world, a country's stations most listened first with genres,
  the song a station announces, and a sleep timer that fades out.
- **Search** for channels, programmes, stations and places ("Ha Noi", "Hà Nội" and "Hanoi" alike), and **Surprise
  me**, a random channel that answered lately.

## Screens

| | |
|---|---|
| ![Parts of the world](docs/screenshots/home-dark.png) | ![Vietnam's channels](docs/screenshots/country-light.png) |
| ![Vietnam's guide](docs/screenshots/guide-dark.png) | ![Favourites](docs/screenshots/favourites-light.png) |
| ![Watching VTV1 with the Faraway tab](docs/screenshots/watching-dark.png) | ![The banner after changing channel](docs/screenshots/banner-light.png) |

Every screen in light and dark is in [docs/screenshots](docs/screenshots) (`tools/snapshots.sh`).

## Install

IINA 1.5 or later (`brew install --cask iina`). Then, in this folder:

```bash
./install.sh --restart
```

copies the plugin into IINA's plugins folder, switches it on and restarts IINA. Then open IINA's **Plugin** menu ›
**Faraway** › **Open Faraway** (⌥⌘T). The first start downloads the channel lists (about 11,000 channels from
iptv-org), which takes a moment; after that they're refreshed once a day in the background.

Other ways:

- `./install.sh --dev` links this folder instead of copying it (for working on the plugin; IINA reads it at each
  start).
- `./install.sh --pack` also writes `Faraway.iinaplgz`, IINA's package, which IINA installs when it's opened.

IINA asks plugins to declare what they use. Faraway asks for: network access (the lists, guides and streams, from any
site, since streams come from everywhere), the video overlay (the channel banner, "Not on air" and the radio
card), and file system access, which IINA requires for loading a channel's streams as one playlist with their own
Referer and User-Agent.

## Share it

- **From GitHub, with updates** (the easy way): in IINA 1.5 or later, Settings › Plugins › Install from GitHub,
  then `lennoxmeldrum/FarawayIINA`. IINA installs the `.iinaplgz` attached to the latest
  [release](https://github.com/lennoxmeldrum/FarawayIINA/releases) and offers each new version as it comes.
- **A file**: send the `.iinaplgz` from the latest release (or `~/Desktop/Apps/FarawayIINA.iinaplgz`). Double-click
  it, or drag it onto IINA, check the permissions and install. It also picks up updates from GitHub, since
  `Info.json` names the repo.
- **A new version**: raise `version` and `ghVersion` in `Info.json`, commit and push to `main` (IINA compares
  `ghVersion` there), then `tools/release.sh "what changed"` packs the plugin with IINA's own `iina-plugin pack` and
  publishes the release.
- Not in IINA's plugin store yet: that's a pull request adding Faraway to `plugins.json` in iina/iina.

## Working on it

```bash
FARAWAY_DATA=/path/to/real/lists node --test
```

runs the shared logic (`lib/`) on real copies of iptv-org's lists and guide files.

```bash
tools/snapshot.sh dark country "country:VN" 10
```

restarts IINA with a test switch (see `testSwitch()` in `global.js`: home, region, country, guide, favourites, search,
radio, settings, play) and saves its windows as PNGs in `docs/screenshots`, in light or dark.
`tools/sync-faraway-data.sh` copies the world data and guide table from the Faraway repo beside this one.

How it fits together, what was learned about IINA's plugin system along the way, and what was tested are in
[SPEC.md](SPEC.md).

## Licence

MIT. See [LICENSE](LICENSE) and [ATTRIBUTION.md](ATTRIBUTION.md).
