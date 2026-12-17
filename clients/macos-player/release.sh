#!/usr/bin/env bash
# Builds the artefact a Homebrew cask installs: a self-contained Calliope.app,
# tarred, with its checksum.
#
# BUILT HERE RATHER THAN IN CI, and that is a constraint rather than a choice.
# The capsule is NSGlassEffectView, which needs the macOS 26 SDK, and GitHub's
# runners are behind. The machine that can build this is the one that uses it.
#
#   clients/macos-player/release.sh 0.3.0
#   gh release create v0.3.0 dist/calliope-0.3.0-arm64.tar.gz --generate-notes
set -euo pipefail

version="${1:?usage: release.sh <version>}"
here="$(cd "$(dirname "$0")" && pwd)"
dist="$here/dist"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

contents="$staging/Calliope.app/Contents"
helper="$contents/Helpers/CalliopePlayer.app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources" "$helper/MacOS" "$dist"

# Must agree with LSMinimumSystemVersion; see install.sh for what happens when
# it is left to swiftc to infer.
target="$(uname -m)-apple-macos26.0"

echo "==> Code"
swiftc -O -swift-version 5 -target "$target" "$here/shared/paths.swift" "$here/shared/mark.swift" \
    "$here/shared/preferences.swift" "$here/daemon/main.swift" "$here/daemon/settings.swift" "$here/daemon/readers.swift" \
    -o "$contents/MacOS/calliope-daemon"
swiftc -O -swift-version 5 -target "$target" "$here/shared/paths.swift" \
    "$here/shared/preferences.swift" "$here/player/main.swift" "$here/player/document.swift" "$here/player/defaults.swift" \
    -o "$helper/MacOS/calliope-player"
install -m 0644 "$here/server/server.py" "$contents/Resources/server.py"

# THE MARK THE PAGE ALREADY WEARS. Drawn from shared/mark.swift rather than
# shipped as an asset: there is no SVG rasteriser on this machine, the shape is
# three primitives, and every size is drawn rather than downsampled -- a 2.2
# unit stroke does not survive scaling 1024 down to 16.
swiftc -O -swift-version 5 -target "$target" "$here/shared/mark.swift" \
    "$here/bundle/make-icon.swift" -o "$staging/make-icon"
"$staging/make-icon" "$contents/Resources/Calliope.icns"
sed "s/__VERSION__/$version/g" "$here/bundle/Calliope-Info.plist" > "$contents/Info.plist"
sed "s/__VERSION__/$version/g" "$here/bundle/CalliopePlayer-Info.plist" > "$helper/Info.plist"

# The command, the skill and the OpenClip extension, exactly as install.sh
# carries them: a cask installs the .app and nothing else, so they are inside it
# or nowhere -- and the extension is what Settings reinstalls from.
echo "==> Command line"
mkdir -p "$contents/Resources/cli"
install -m 0755 "$here/cli/calliope" "$contents/Resources/cli/calliope"
install -m 0755 "$here/cli/calliope.py" "$contents/Resources/cli/calliope.py"
cp -R "$here/skill" "$contents/Resources/skill"
mkdir -p "$contents/Resources/openclip"
install -m 0644 "$here/openclip/openclip.json" "$here/openclip/icon.svg" \
    "$here/openclip/calliope.py" "$contents/Resources/openclip/"
# Built already (clients/in-app-readers/dist), so that installing needs no Node.
mkdir -p "$contents/Resources/readers"
cp -R "$here/../in-app-readers/dist/browser" "$here/../in-app-readers/dist/obsidian" "$contents/Resources/readers/"

# SEALED IN, NEVER WRITTEN TO. A cask installs the .app and nothing else, so
# anything the app needs at runtime has to be inside it: an interpreter it does
# not have is an app that installs cleanly and can never speak. Built once here
# and covered by the signature.
# AN INTERPRETER, COPIED IN -- NOT A VENV. `uv venv` writes bin/python as a
# symlink to uv's own managed Python, which is an absolute path into the build
# machine's home directory. codesign refuses it outright ("invalid destination
# for symbolic link in bundle") and it would have been worse if it had not:
# an app that installs cleanly on somebody else's Mac and points at an
# interpreter that is not there.
#
# python-build-standalone, which is what uv manages, derives sys.prefix from
# its own executable path at run time. Measured: copied elsewhere it reports
# the copy, and no symlink inside it is absolute. 72 MB.
echo "==> Python"
uv python install 3.12 >/dev/null 2>&1 || true
# `uv python find` prints the interpreter; its prefix is two directories up,
# and -P resolves the version symlink so the copy is of real files.
source_python="$(cd "$(dirname "$(uv python find 3.12)")/.." && pwd -P)"
cp -R "$source_python" "$contents/Resources/python"
uv pip install --quiet --python "$contents/Resources/python/bin/python3" \
    --break-system-packages -r "$here/server/requirements.txt"
# Where it was installed here is nobody else's business.
grep -rlI "$HOME" "$contents/Resources/python" | while IFS= read -r file; do
    LC_ALL=C sed -i '' "s|$HOME|/opt|g" "$file"
done
# EVERY MODULE COMPILED NOW, AND NEVER CHECKED AGAIN. Python compiles what it imports and writes
# it beside the source, and what uv had cached no longer matched the copies' dates: the first
# `calliope --help` rewrote files inside the signed app, and its signature was broken from then on.
find "$contents/Resources/python" -name __pycache__ -type d -prune -exec rm -rf {} +
"$contents/Resources/python/bin/python3" -m compileall -q -j 0 --invalidation-mode unchecked-hash \
    -s "$staging" "$contents/Resources/python/lib" > /dev/null || true    # some test files are broken on purpose

echo "==> Model"
models="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
cache="${CALLIOPE_MODEL_CACHE:-$HOME/.local/share/calliope}"
for file in kokoro-v1.0.onnx voices-v1.0.bin; do
    if [ -f "$cache/$file" ]; then
        cp "$cache/$file" "$contents/Resources/$file"
    else
        curl -fL --progress-bar -o "$contents/Resources/$file.part" "$models/$file"
        mv "$contents/Resources/$file.part" "$contents/Resources/$file"
    fi
done

# INSIDE OUT: codesign seals what it finds, so a nested bundle signed after its
# container invalidates the container's seal. Ad-hoc, because the cask strips
# the quarantine attribute that would otherwise make Gatekeeper ask about it.
echo "==> Signature"
codesign --force --sign - "$contents/Helpers/CalliopePlayer.app"
codesign --force --sign - "$staging/Calliope.app"
codesign --verify --strict --deep "$staging/Calliope.app"
# And still whole after it was used.
"$contents/Resources/cli/calliope" --help > /dev/null
"$contents/Resources/python/bin/python3" -c "import kokoro_onnx, http.server"
codesign --verify --strict --deep "$staging/Calliope.app"

echo "==> Archive"
archive="$dist/calliope-$version-$(uname -m).tar.gz"
# --no-xattrs: a tarball carrying the build machine's extended attributes is a
# tarball carrying its quarantine flags.
tar --no-xattrs -czf "$archive" -C "$staging" Calliope.app
shasum -a 256 "$archive" | tee "$archive.sha256"
echo
echo "  $(du -h "$archive" | cut -f1)  $archive"
