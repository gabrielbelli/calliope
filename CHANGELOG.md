# Changelog

What changed in each release, for people running Calliope. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Every release is a `v*` tag on
`main`; its images are published to `ghcr.io/gabrielbelli/calliope-*` under the
same version.

## [Unreleased]

## [0.3.0] — 2026-12-17

Calliope reads where you are: in the web page, in the Obsidian note, and
everywhere else in a window that keeps the formatting of what was selected.

### Upgrading from 0.2.0

- **Image tags** in `compose.yaml` move to `v0.3.0`.
- **Mac app:** macOS asks for Accessibility again after an upgrade, as it does
  for every copy of a program.

### Added

- **Mac app: the reader keeps a selection's formatting.** Headings, lists,
  checkboxes, tables, quotes and code are drawn as they were selected, from a
  page, a document or Markdown. Bullets, addresses and code are not spoken.
- **Mac app: a browser extension and an Obsidian plugin.** ⌥⌘S over a selection
  in either reads it in the page or the note, marking each word there, instead
  of opening the capsule. Install them from *Settings › Integrations*.
- A switch in *Settings › Integrations* that turns reading in place off, for
  the capsule everywhere.
- **Satellites: a CM6206 card's optical input.** A Raspberry Pi with that USB
  card plays a television's optical output, with a volume of its own, and turns
  it down while the satellite speaks. The hub, the page and Home Assistant
  (integration 0.3.2) have a switch and a slider for it.
- `calliope speak --app` and `--selection`, for programs that hand over a
  selection with its formatting and the application it came from.

### Changed

- Mac app: a selection longer than a phrase is copied to read its formatting,
  and the clipboard is put back. Before, it was copied only where Accessibility
  gave nothing.

### Fixed

- Mac app from Homebrew: using it wrote files inside the app, which broke its
  signature. It now leaves itself as it was installed.
- Mac app: the local API refuses a web page that sends no `Origin`, such as an
  image's address. Such a page could reach its GET routes, though not read
  the answers.
- Admin warned about every secret ever imported from a service's environment,
  for good, even after the variable was removed. A service now reports the
  copies it still has set, and the warning lasts exactly as long as they do.

## [0.2.0] — 2026-10-04

The release that makes Calliope something to leave running: it needs a sign-in,
it reaches rooms through satellites, it fetches links itself, and it can borrow
a GPU.

### Upgrading from 0.1.x

- **Everything needs a sign-in now.** The first visit asks for the admin
  password set in `CALLIOPE_ADMIN_PASSWORD`, and that sign-in replaces it. Every
  client that called the API without a key — Home Assistant, the Mac app,
  scripts — needs an API key from *Account › API keys*.
- **MeTube is gone.** The web page fetches pasted links itself. Remove the
  MeTube service and its `UI_METUBE_*` settings from your compose file.
- **Image tags** in `compose.yaml` move to `v0.2.0`.

### Added

- **Sign-in, users and roles.** Accounts with the roles `admin`, `user` and
  `user-jobs` (`user-jobs` may also queue long-form jobs); sessions that last up
  to a year, or 30 days unused; a forced password change on first sign-in.
- **API keys with scopes.** Several keys per person, each from a preset
  (`user`, `user-jobs`, `speak-only`, `transcribe-only`, `read-only`,
  `monitor`, `home-assistant`, `firmware-release`, `admin`), revocable and
  listed with when each was last used.
- **A secret manager** in *Admin › Secrets* for the stack's own credentials —
  the Home Assistant token, external model keys — instead of environment
  variables, with an audit trail of who changed what.
- **Satellites.** A hub service and two nodes — a Raspberry Pi and an ESP32-S3
  (Korvo-2) — with wake words, a double-check transcription before a command
  word acts, AirPlay on the Pi, optional web search through SearXNG (bundled,
  external, or off), and a Home Assistant integration (0.3.1) that exposes them
  as entities and speakers.
- **Links fetched by the page itself**, with yt-dlp and a small cache (files up
  to 128 MiB kept for a day; a clip taken from a link is capped at 64 MiB):
  transcribe a video's audio, or use its own captions.
- **A GPU runner.** `calliope-tts-runner` runs the long-form engines on an
  always-on Linux card beside the desktop runner; each job goes to whichever
  free runner is faster ([ADR 0025](docs/adr/0025-a-linux-gpu-runner.md)).
- **Speech to text clips and vocabulary**: transcribe one window of a file
  (`clip_start`, `clip_end`), per-request terms, saved glossaries and decoder
  boost.
- **The Mac app, rebuilt.**
  - Settings in the macOS 26/27 style: General, Voices, Engines, Local API,
    Integrations.
  - A preferred voice for each language you add, from this Mac or your
    Calliope server.
  - Two engines behind switches, *This Mac* and *Calliope server*, with a
    connection test.
  - The Kokoro model loads when needed and is released when idle; Calliope
    holds about 75 MB at rest instead of about 500 MB.
  - A local API other apps and scripts can use, holding the server key in one
    place.
  - The `calliope` command: speak, save, transcribe files and links, translate,
    fetch, glossaries, jobs, voice clips, voices, status.
  - A generic agent skill (`calliope-voice`) for spoken explanations, and a
    *Reinstall* button for OpenClip's Speak action.

### Changed

- The web page keeps its bead-in-socket dock and lamp identity through the new
  Account and Admin pages; Admin uses the full width.
- `/health` tells an anonymous caller only `ok` or `degraded`; the per-backend
  detail needs a key.

### Removed

- Keyless API access.
- MeTube, and the gateway's clone-from-link route.

### Fixed

- A wake word was let through unchecked when speech to text was slow to list
  its engines; the hub no longer waits for that list, and a command word that
  cannot be double-checked is ignored rather than trusted.
- OpenClip showed no icon for Speak: the icon's SVG was not well-formed.

## [0.1.2] — 2026-09-19

### Fixed

- tts-long writes a job's record before announcing that it finished.
- The Mac installer reports the version it installs.

### Changed

- The README is a page about the project rather than a transcript.

## [0.1.1] — 2026-09-19

### Added

- The Mac player became an application with a menu bar item, a hotkey, a voice
  you can choose and a Calliope server switch.

### Fixed

- `/health` and the page no longer tell strangers about the deployment.
- A ceiling on uploads.
- Kokoro's phonemiser runs one request at a time.

## [0.1.0] — 2026-09-19

The first release: speech to text, speech, long-form cloned speech and an
OpenAI-compatible gateway, with a web page and a Mac player.

[Unreleased]: https://github.com/gabrielbelli/calliope/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/gabrielbelli/calliope/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/gabrielbelli/calliope/releases/tag/v0.2.0
