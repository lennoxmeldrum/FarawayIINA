#!/bin/bash
# Installs Faraway into IINA: a copy of the plugin in IINA's plugins folder, switched on. IINA reads plugins when it
# starts, so quit and reopen IINA afterwards (--restart does it).
#   ./install.sh            install a copy (what IINA itself does with a .iinaplgz)
#   ./install.sh --dev      link this folder instead, for working on it (IINA reads the files here at each start)
#   ./install.sh --pack     also write Faraway.iinaplgz (IINA's package, a zip) next to this script
#   ./install.sh --restart  quit IINA first and open it again after
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
id="com.lennoxmeldrum.faraway"
plugins="$HOME/Library/Application Support/com.colliderli.iina/plugins"
files=(Info.json global.js main.js prefs.html lib data ui LICENSE)
dev=0; pack=0; restart=0
for a in "$@"; do
  case "$a" in
    --dev) dev=1 ;;
    --pack) pack=1 ;;
    --restart) restart=1 ;;
    *) echo "unknown option $a" >&2; exit 2 ;;
  esac
done
[ -d /Applications/IINA.app ] || { echo "IINA isn't in /Applications (brew install --cask iina)" >&2; exit 1; }

if [ "$restart" = 1 ] && pgrep -x IINA >/dev/null; then
  osascript -e 'quit app "IINA"' >/dev/null 2>&1 || true
  for _ in $(seq 1 50); do pgrep -x IINA >/dev/null || break; sleep 0.2; done
fi

mkdir -p "$plugins"
rm -rf "$plugins/$id.iinaplugin" "$plugins/$id.iinaplugin-dev" "$plugins/Faraway.iinaplugin-dev"
if [ "$dev" = 1 ]; then
  ln -s "$here" "$plugins/$id.iinaplugin-dev"
  echo "Linked $here as a development plugin"
else
  dest="$plugins/$id.iinaplugin"
  mkdir -p "$dest"
  for f in "${files[@]}"; do ditto --noextattr --noqtn "$here/$f" "$dest/$f"; done
  echo "Installed a copy in $dest"
fi
defaults write com.colliderli.iina "PluginEnabled.$id" -bool true

if [ "$pack" = 1 ]; then
  out="$here/Faraway.iinaplgz"
  tmp="$(mktemp -d)"
  mkdir -p "$tmp/Faraway"
  for f in "${files[@]}"; do ditto --noextattr --noqtn "$here/$f" "$tmp/Faraway/$f"; done
  (cd "$tmp/Faraway" && rm -f "$out" && zip -qr -X "$out" .)
  rm -rf "$tmp"
  echo "Packed $out"
fi

if [ "$restart" = 1 ]; then open -a IINA; fi
