#!/bin/bash
# Publishes a new version for everyone who installed Faraway from GitHub: packs the plugin with IINA's own tool and
# makes a GitHub release with the .iinaplgz attached (IINA installs that file rather than the whole repo).
#   1. raise "version" and "ghVersion" in Info.json, commit and push to main (IINA compares ghVersion on main);
#   2. tools/release.sh "What changed, in a line or two"
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
notes="${1:?release notes}"
version="$(node -p "require('$here/Info.json').version")"
tool=/Applications/IINA.app/Contents/MacOS/iina-plugin
[ -x "$tool" ] || { echo "IINA isn't in /Applications" >&2; exit 1; }
[ -z "$(git -C "$here" status --porcelain)" ] || { echo "Commit and push first" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/Faraway"
for f in Info.json global.js main.js prefs.html LICENSE ATTRIBUTION.md lib data ui; do
  ditto --noextattr --noqtn "$here/$f" "$work/Faraway/$f"
done
(cd "$work" && "$tool" pack Faraway >/dev/null)
pkg="$work/Faraway-$version.iinaplgz"
[ -f "$pkg" ] || { echo "iina-plugin didn't make $pkg" >&2; exit 1; }
GH_TOKEN="${GH_TOKEN:-$(gh auth token --user lennoxmeldrum)}" \
  gh release create "v$version" "$pkg" --repo lennoxmeldrum/FarawayIINA --title "Faraway $version" --notes "$notes"
cp "$pkg" "$here/../FarawayIINA.iinaplgz"
echo "Released v$version; ~/Desktop/Apps/FarawayIINA.iinaplgz is the same file"
