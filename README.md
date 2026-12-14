# Deck

A Windows desktop media player built with Electron for watching YouTube, Twitch, Kick, Bilibili, Niconico, Rumble, podcasts, and local video/audio files in one window instead of juggling browser tabs.

![Deck home screen with live channels, continue watching, and grouped Media library](docs/screenshots/home-workspace.png)

## What it does

### Multi-stream playback & flexible layouts
- **Paste any link or drop a file**: Plays YouTube videos/clips/playlists/live streams, Twitch channels/VODs/clips, Kick live HD & VODs (with live seek/back-buffer), Bilibili & Niconico (including `b23.tv` short links), Rumble, DGG, direct HLS/MPD streams, and local media (`mp4`, `mkv`, `webm`, `flac`, etc.).
- **Equal default multi-slot layouts + drag-resize**: Watch a single stream or split the window into Grid, Stack, or Sidebar arrangements (2 to 16 slots). Slots default to equal sizing and can be dragged individually by their seam handles — custom splits persist per layout and reset in one click (`Alt+G` or double-click).
- **Per-slot controls & Live DVR**: Independent per-slot volume, mute/solo, quality, fine-grained playback speed (custom step size + slider), bandwidth caps, adaptive VOD buffering, automatic stream-ad muting (with live `AD` indicator), and Live DVR pause/rewind/catch-up.
- **Native live & VOD chat + X (Twitter) feed**: Tabbed or side-by-side chat with Twitch/Kick native chat readers, VOD chat replay, per-channel visibility memory, automatic chat hiding when focusing a local-file slot, and an optional built-in X timeline pane on its own cookie jar.

![Multi-slot Sidebar layout with live discovery cards and drag-resizable split handles](docs/screenshots/multi-slot-resize.png)

![Active video playback with slot controls, subtitles, and expanded sidebar](docs/screenshots/player-and-queue.png)

### Media Library vs. manual Media Queue
- **Media Library (sidebar)**: Keeps your long-term watchlist of local files, online videos, and channels grouped by platform, channel, or AI topic, with finish-time estimates, a play-until-deadline planner, smart fill, new-upload filters, and optional AI removal memory.
- **Manual Media Queue (floating & pop-out)**: A dedicated manual-only playback queue that drives autoplay-next on stream end. Supports drag-to-reorder, Shift+click range removal, watched progress bars, live hover previews, collapse/minimize, and an independent pop-out window.
- **Two-destination `+` popover**: Clicking `+` on any card, playlist, shelf, or browser row opens a persistent two-option popover so you can toggle **Media library** and **Media queue** independently without reopening. Dropping a local file onto an occupied slot prompts **Add to queue / Replace / Cancel**.

![Pop-out Media Queue with watched progress, drag handles, and live hover preview](docs/screenshots/media-queue-popout.png)

![Two-option add destination popover for toggling Media library and Media queue](docs/screenshots/add-destination-popover.png)

### Library, Favorites, and Watch History
- **Favorites and Library table**: Save channels, playlists, and videos across platforms, filter by **Live only** or custom tags, sort by column, refresh video metadata on a configurable interval, or export to CSV.
- **Watch History**: Searchable timeline with thumbnails, progress bars, finished indicators, platform icons, and speech/transcript search across past videos.
- **VOD and Clip browsers**: Browse channel uploads, past broadcasts, and clips in a dedicated window without interrupting active playback.

![Saved Library table with multi-platform channels and filters](docs/screenshots/library-favorites.png)

![Watch history with thumbnails, progress bars, and speech search](docs/screenshots/history-view.png)

### Subtitles, transcripts, chapters & skip markers
- **Local and online transcription**: Transcribe local video/audio files offline via a local Whisper engine or through a configured AI provider, with clickable timestamps, TXT/SRT/VTT export, and a built-in subtitle correction editor (overlap detection & non-drifting auto-fix).
- **Pop-out Transcript window**: Auto-synced transcript view with 16:9 frame previews per line, search, and manual-scroll pause with one-click return to current playback.
- **AI Chapters & Skip markers**: Pulls description chapters or generates full-video topic chapters (with configurable chapter length and automatic resume on partial failures), plus **Skip Intro / Recap / Credits** buttons powered by SponsorBlock, subtitle/acoustic cues, per-show memory, and web-search fallback.
- **Optional mpv backend**: Native local playback can use an installed `mpv` binary with HDR passthrough/tonemapping, WASAPI exclusive audio, subtitle styling, and frame-accurate screenshots.

![Pop-out transcript window with frame thumbnails and auto-sync](docs/screenshots/transcript-window.png)

### Integrated Browser, Network Health & Fast Navigation
- **Command palette (`Ctrl+K`)**: Jump to channels (`@`), commands (`>`), settings (`?`), history, library items, transcripts, or VOD browsers from the keyboard.
- **Integrated Website slots & Site Shield**: Open arbitrary web pages in any slot with built-in ad/tracker request blocking, per-slot toggle, subdomain-aware allowlist, and breakage reporting.
- **Network Health diagnostics**: Live download speed, latency, stability, and stream-capacity charts with outlier filtering, PNG export, and breakage logs.
- **Notifications**: Independent Windows and in-app Deck pop-ups with channel avatars, quiet hours, and per-channel mute controls.

![Network health chart with outlier filtering and stream capacity stats](docs/screenshots/network-health.png)

![Ctrl+K command palette searching VODs, library, and commands](docs/screenshots/command-palette.png)

![Deck settings dialog](docs/screenshots/settings-playback.png)

### Two editions
- **Deck (Standard)**: The main media player without torrent features.
- **Deck Torrents**: Adds a separate **Torrent Browser** window (`More → Torrent Browser` or `Ctrl+K`) that connects to a local qBittorrent Web UI (credentials stored with Windows encryption) and supports direct sources plus an optional local Jackett helper. Uses its own profile so both editions can be installed side by side.

---

## Downloads

Pre-built Windows binaries are published on the [Releases](../../releases) page for both architectures:

| Edition | Architecture | Installer | Portable |
| --- | --- | --- | --- |
| **Standard** | Windows x64 | `Deck-Setup-<ver>-x64.exe` | `Deck-Standard-<ver>-x64-win.zip` |
| **Standard** | Windows ARM64 | `Deck-Setup-<ver>-arm64.exe` | `Deck-Standard-<ver>-arm64-win.zip` |
| **Torrents** | Windows x64 | `Deck-Torrents-Setup-<ver>-x64.exe` | `Deck-Torrents-<ver>-x64-win.zip` |
| **Torrents** | Windows ARM64 | `Deck-Torrents-Setup-<ver>-arm64.exe` | `Deck-Torrents-<ver>-arm64-win.zip` |

Each release includes `SHA256SUMS.txt` so you can verify downloads before running them. If you use a portable ZIP, keep the extracted folder intact when launching the `.exe`.

---

## Running from source

Requires [Node.js](https://nodejs.org) (20+ recommended). For local transcription and media probing, make sure `ffmpeg` and `ffprobe` are on `PATH` (or point Deck to them in Settings).

```bash
npm install
npm start
```

Development runs include the Torrents edition by default. To test the Standard edition locally:

```powershell
$env:DECK_EDITION="standard"
npm start
```

### Building installers and portable ZIPs

Renderer source files live under `renderer/src/` and are assembled into `renderer/` before launch or packaging.

```bash
# Build Standard + Torrents for Windows x64 (NSIS setup + portable ZIP)
node scripts/build-editions.js --arch=x64 --zip

# Build Standard + Torrents for Windows ARM64 (NSIS setup + portable ZIP)
node scripts/build-editions.js --arch=arm64 --zip
```

Useful checks:

```bash
npm run check:renderer        # Verify generated renderer matches renderer/src/
npm test                      # Run core unit tests
npm run check:state-machines  # Run state-machine core tests
npm run verify:dist           # Verify dist/ manifests and checksums
npm run check:deck-executables
```

## More docs

- [CHANGELOG.md](CHANGELOG.md) — Release history and build verification records
- [docs/state-machines.md](docs/state-machines.md) — State-machine architecture for playback and transcription
