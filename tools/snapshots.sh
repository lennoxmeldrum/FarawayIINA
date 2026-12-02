#!/bin/bash
# Walks every Faraway screen in one IINA session and saves the windows as PNGs in docs/screenshots, light or dark:
#   tools/snapshots.sh dark
#   tools/snapshots.sh light
# It restarts IINA with a test switch (see testSwitch() in global.js), then drives it by writing the next switch to
# the plugin's test.txt. It adds test favourites; tools/snapshots.sh --clean removes Faraway's favourites, recents and
# health marks afterwards (the downloaded lists and guides stay). Needs Screen Recording for screencapture -l.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
data="$HOME/Library/Application Support/com.colliderli.iina/plugins/.data/com.lennoxmeldrum.faraway"
if [ "${1:-}" = --clean ]; then rm -f "$data/library.json"; echo "Faraway's favourites, recents and health marks cleared"; exit 0; fi
look="${1:?light or dark}"
only="${2:-all}"   # "player" walks only the watching and radio screens
out="${SNAP_OUT:-$here/docs/screenshots}"
cache="$HOME/Library/Caches/FarawayIINA-tools"
mkdir -p "$out" "$cache"
[ "$cache/windows" -nt "$here/tools/windows.swift" ] || swiftc -O "$here/tools/windows.swift" -o "$cache/windows"
dead="${FARAWAY_DEAD_CHANNEL:-LaoSVTV.vn}"

say() { printf '%s\n' "$*" >&2; }
send() { printf '%s\n' "$@" > "$data/test.txt"; for _ in $(seq 1 60); do [ -e "$data/test.txt" ] || return 0; sleep 1; done; say "IINA didn't pick up: $*"; }
# A window's id: on screen first; else one macOS calls off screen (another window over it), which screencapture -l
# still captures.
wid() { "$cache/windows" IINA | awk -F$'\x1f' -v want="$1" '$2>=0 && $2<=3 && $4!="" && $5>=300 { f = index($4, "Faraway — ") == 1; other = !f && index($4, " — ") > 0; if (!other && (want == "window") == f) { if ($3 == 1) { print $1; found = 1; exit } else if (!off) off = $1 } } END { if (!found && off) print off }'; }
shot() { # $1 window|player, $2 name
  local id; id="$(wid "$1")"
  if [ -z "$id" ]; then say "no $1 window for $2"; return; fi
  screencapture -x -o -l"$id" "$out/$2-$look.png" && say "$out/$2-$look.png"
}

# Start IINA in the asked-for look, with the Faraway window open. IINA's own theme is read live, so it stays set for
# the whole walk and is put back at the end.
old_theme="$(defaults read com.colliderli.iina themeMaterial 2>/dev/null || true)"
put_back() {
  defaults delete com.colliderli.iina NSRequiresAquaSystemAppearance >/dev/null 2>&1 || true
  if [ -n "$old_theme" ]; then defaults write com.colliderli.iina themeMaterial -int "$old_theme"; else defaults delete com.colliderli.iina themeMaterial >/dev/null 2>&1 || true; fi
}
trap put_back EXIT
SNAP_KEEP_LOOK=1 SNAP_OUT="$cache/start" "$here/tools/snapshot.sh" "$look" start "home" 4 >/dev/null 2>&1 &
starter=$!
for _ in $(seq 1 240); do [ -n "$(wid window)" ] && break; sleep 1; done
wait "$starter" || true

if [ "$only" = all ]; then
send home;                      sleep 4;  shot window home
send "region:se";               sleep 4;  shot window region
send "country:VN";              sleep 8;  shot window country
send "guide:VN";                sleep 6;  shot window guide
send "search:news";             sleep 10; shot window search
send "radio";                   sleep 6;  shot window radio
send "radio:VN";                sleep 10; shot window radio-country
send "settings";                sleep 3;  shot window settings
send "fav:VTV1.vn" "fav:VTV4.vn" "fav:NHKWorldJapan.jp" "fav:France24.fr@English" "fav:NBCNewsNOW.us" "fav:CNA.sg" "favourites"
sleep 20;                                 shot window favourites
send "favourites:guide";        sleep 6;  shot window favourites-guide
fi
send "play:VTV1.vn";            sleep 40; shot player watching; shot window watching-window
send "player:next";             sleep 25
send "player:banner";           sleep 3;  shot player banner
send "sidebar:list";            sleep 3;  shot player sidebar-list
send "sidebar:guide" "play:$dead"; sleep 75; shot player off-air
send "station:VN";              sleep 30; shot player radio-playing; send "radio:VN"; sleep 3; shot window radio-window
send "surprise";                sleep 45; shot player surprise
say done
