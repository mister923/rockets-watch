#!/usr/bin/env bash
# Install Exeldro's "Move" OBS plugin (the .deb) on a native apt OBS install.
# Detected setup: OBS Studio (apt/PPA), Ubuntu Noble. Move 3.2.x needs OBS 31.1+,
# which you have (32.1.1), so the latest release is used.
#
# Run:  bash install-move.sh        (will sudo for the package install)
set -euo pipefail

if command -v flatpak >/dev/null && flatpak list 2>/dev/null | grep -qi obsproject; then
  echo "Flatpak OBS detected — use the Flatpak plugin instead of this .deb:"
  echo "  flatpak install flathub com.obsproject.Studio.Plugin.MoveTransition"
  exit 1
fi

echo "Finding latest Move release for Linux…"
url=$(curl -fsSL https://api.github.com/repos/exeldro/obs-move-transition/releases/latest \
  | grep -Eo 'https://[^"]+x86_64-linux-gnu\.deb' \
  | grep -v dbgsym \
  | head -1)

if [ -z "${url:-}" ]; then
  echo "Could not find a linux .deb asset. Install manually from:"
  echo "  https://github.com/exeldro/obs-move-transition/releases/latest"
  exit 1
fi

deb="/tmp/$(basename "$url")"
echo "Downloading $url"
curl -fL "$url" -o "$deb"

echo "Installing (sudo)…"
sudo apt install -y "$deb"

echo
echo "✓ Move installed. Restart OBS, then:"
echo "  Scene Transitions dock → + → Move → name it 'Move', Duration ~400ms, Easing In/Out."
