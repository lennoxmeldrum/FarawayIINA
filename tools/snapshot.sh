#!/bin/bash
# Restarts IINA with one of Faraway's test switches and saves its windows as PNGs, in light or dark.
#   tools/snapshot.sh dark country "country:VN" 12
#   tools/snapshot.sh light watching "play:VTV1.vn" 20
# The switch goes in the plugin's data folder as test.txt (global.js reads it once at start and deletes it); see
# global.js testSwitch() for the list. Light mode sets IINA's own theme to Light and asks macOS for the light look
# (NSRequiresAquaSystemAppearance) for IINA only; both are put back afterwards. Windows are captured with
# screencapture -l, so the app running this needs Screen Recording.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
look="${1:?light or dark}"; name="${2:?a name for the files}"; switch="${3:-home}"; wait="${4:-10}"
out="${SNAP_OUT:-$here/docs/screenshots}"
data="$HOME/Library/Application Support/com.colliderli.iina/plugins/.data/com.lennoxmeldrum.faraway"
cache="$HOME/Library/Caches/FarawayIINA-tools"
mkdir -p "$out" "$data" "$cache"
[ "$cache/windows" -nt "$here/tools/windows.swift" ] || swiftc -O "$here/tools/windows.swift" -o "$cache/windows"

quit_iina() {
  if pgrep -x IINA >/dev/null; then
    osascript -e 'quit app "IINA"' >/dev/null 2>&1 || true
    for _ in $(seq 1 50); do pgrep -x IINA >/dev/null || return 0; sleep 0.2; done
    pkill -x IINA || true; sleep 1
  fi
}
restore() {
  defaults delete com.colliderli.iina NSRequiresAquaSystemAppearance >/dev/null 2>&1 || true
  if [ -n "${old_theme:-}" ]; then defaults write com.colliderli.iina themeMaterial -int "$old_theme"; else defaults delete com.colliderli.iina themeMaterial >/dev/null 2>&1 || true; fi
}

old_theme="$(defaults read com.colliderli.iina themeMaterial 2>/dev/null || true)"
quit_iina
if [ "$look" = light ]; then
  defaults write com.colliderli.iina NSRequiresAquaSystemAppearance -bool true
  defaults write com.colliderli.iina themeMaterial -int 2
else
  defaults delete com.colliderli.iina NSRequiresAquaSystemAppearance >/dev/null 2>&1 || true
  defaults write com.colliderli.iina themeMaterial -int 0
fi
# tools/snapshots.sh keeps the look for its whole session and puts it back itself.
[ -n "${SNAP_KEEP_LOOK:-}" ] || trap restore EXIT
printf '%s\n' "$switch" > "$data/test.txt"
open -a IINA
# Wait for the window the switch asks for (IINA can be slow to start on a busy Mac), then give it time to fill in.
want="Faraway — "; case "$switch" in play:*|surprise*) want="player" ;; esac
for _ in $(seq 1 120); do
  if "$cache/windows" IINA | awk -F$'\x1f' -v w="$want" '$2==0 && $3==1 && $4!="" && (w=="player" ? index($4,"Faraway — ")!=1 : index($4,w)==1) {f=1} END {exit !f}'; then break; fi
  sleep 1
done
sleep "$wait"

n=0
while IFS=$'\x1f' read -r id layer on title w h; do
  [ "$layer" -le 3 ] && [ -n "$title" ] && case "$title" in *" — "*) [ "${title#Faraway — }" != "$title" ] ;; *) true ;; esac && [ "${w%.*}" -ge 300 ] || continue
  n=$((n + 1))
  kind=player; case "$title" in "Faraway — "*) kind=window ;; esac
  file="$out/$name-$kind-$look.png"
  screencapture -x -o -l"$id" "$file"
  echo "$file ($title, ${w}x${h})"
done < <("$cache/windows" IINA)
[ "$n" -gt 0 ] || echo "no IINA windows to capture" >&2
