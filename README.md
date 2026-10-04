# Deck (desktop app)

A small Electron desktop app that plays YouTube videos and Twitch channels/VODs/clips from a pasted URL, in its own native window.

## Run it

You'll need [Node.js](https://nodejs.org) installed. Then, in this folder:

```bash
npm install
npm start
```

That launches the app as its own window (not a browser tab). Paste a link and press **Play**.

## Package it as a standalone installer (optional)

To turn this into a double-clickable `.app` / `.exe` / `.AppImage` you don't need Node installed to run:

```bash
npm run dist
```

Built installers land in a `dist/` folder. See the [electron-builder docs](https://www.electron.build/) for platform-specific signing/notarization options.

> Unsigned builds (like these) trigger a Windows SmartScreen warning on first
> launch — click **More info → Run anyway**. It goes away once the binary
> gains reputation or you sign with a certificate.

## Releases & auto-updates (replaces the manual zip chain)

1. Set the release repo in `package.json` → `build.publish` (`owner`/`repo`).
2. Bump `version`, then `npm run dist`. Publish the files from `dist/` (the `.exe`/`.dmg`/`.AppImage` plus `latest*.yml`) as a GitHub Release (draft or public).
3. The installed app checks that release feed on launch and via **More ▸ Check for updates**, downloads in the background, and offers a restart-to-install. No more `deck-vN.zip` snapshots.

Or push a `v*` tag — `.github/workflows/release.yml` builds and publishes automatically (`GH_TOKEN` provided by Actions; set repo first).

To skip update checks (e.g. automated tests), set `DECK_SKIP_UPDATE=1`.

## Backup & crash safety

- **More ▸ Export backup** downloads favorites, presets, queue, notes, tags, resume positions and settings as JSON; **Import backup** restores them (reloads Deck).
- On every quit Deck also writes an emergency auto-backup (newest 5 kept in `backups/` inside the app-data folder).
- Only one Deck runs at a time — launching again focuses the window and opens any pasted URLs in it. `deck://open?url=<link>` links open straight in Deck.
- A dead video engine auto-reloads (your layout restores); a frozen window offers Reload/Close; main-process errors are logged to `deck-crash.log` in the app-data folder.

## Spotify Web API remote (Premium)

Settings → Spotify Client-ID → **Connect Spotify** (register `http://127.0.0.1:19234/oauth/spotify/callback` in the Spotify Dashboard; loopback ports are flexible). Deck becomes a remote for Spotify on your phone/desktop/web player: native transport bar (play/pause/next/seek), real now-playing + artwork, device picker (🔈), library browser (playlists, liked songs, search), and playlist import (tracks → media queue + ★ favorites). Full-track control needs Premium — Deck reads your plan and says so; otherwise embeds keep playing previews.

## Layouts & per-slot settings

The layout button opens a picker for 1 / 2 / 4 / **6** / **9** streams (the startup default is in Settings). The **⚙** button on each slot opens quality (YouTube `vq` / Twitch best-effort), per-slot speed (YouTube + local), captions (YouTube, reloads stream), and Up-next (YouTube uploads / Twitch VOD series need API keys; local files use the queue). Quality/CC changes reload that slot; speed does not.

When the bandwidth guard (Settings → max concurrent) is hit, Deck first caps a background YouTube/VOD/local slot at 480p (Q↓ badge); capping can stretch the guard to at most 2× its value, after which it **pauses** a background slot (⏸ BW badge) instead of refusing — closing any slot resumes it.

## Audio, clips & library (v26 feature pack)

- **Per-slot EQ + compressor** — Mixer ▸ `EQ` on any native slot (local file, Kick/Twitch VOD) opens a 5-band strip (bass / low-mid / mid / high-mid / treble, ±12 dB) plus a loudness compressor for hot streams. `B`/flat reset included; settings persist per slot.
- **Lip-sync nudge** — `−` / `+` buttons in the mixer move the per-slot delay ±10 ms (clamped 0–500 ms), no slider dragging needed.
- **Left / Right isolate** — `L` / `R` buttons in the mixer play one side on both ears (language-split streams); `MONO` fold-down stays as-is.
- **Peak meter in the slot chrome** — each slot shows a tiny live level pill (same fade-out logic as the other chrome buttons).
- **Instant clips** — More ▸ *Clip buffer* starts a rolling capture of the active slot; `C` (or *Save clip*) writes the last N seconds to an auto-named MP4 (`slot1-<title>-clip-<time>`, `Shift+click` the buffer button to change N, default 30 s).
- **Screenshots** — `P` saves the active slot to PNG (Shift+P = 5-frame burst). Native players grab the real frame; embeds use one cropped capture frame.
- **Recording markers** — press `B` while recording to drop chapter markers; they are saved next to the video as `.markers.json` and listed under More ▸ *Recording markers…*.
- **Audio-only recording** — More ▸ *Record: audio-only* (podcast mode): native slots are tapped straight from the mixer chain into an `.m4a`, so the file needs no video stripping.
- **Recording scheduler** — More ▸ *Recording scheduler…*: add a channel + local-time window + days; Deck checks live status (Kick/YouTube key-free, Twitch with Client-ID) and records automatically while you are away. Arm capture once per session.
- **Smart queue** — *Smart: all live favorites* opens what fits the grid and queues the rest; More ▸ *Queue all live favorites* fills the queue without touching the slots.
- **Watch Later** — a persistent list distinct from the queue (LIBRARY ▸ WATCH LATER), with check-off and *Clear done*. `Alt+B` adds the active slot.
- **Queue mastery** — multi-select checkboxes, drag-reorder, **⇑ Top / ⇓ Bottom / × Sel** toolbar buttons.
- **Named playlists** — *Save playlist* (queue or selected items), Load (hold = delete), Share (copies a `deckpl1.…` code to the clipboard **and** downloads the JSON), Import (code / raw JSON / JSON URL).
- **Up-next v2** — More ▸ *Up next: related sidebar* shows per-slot suggestions (YouTube title-search, Twitch same-game live + channel VODs, Kick same-channel videos) with ▶ play-in-slot and ＋ queue; follows the active slot.
- **Continue-watching v2** — per-item ✓ *mark finished*, a **Resume all** button, and the existing % + remove buttons.
- **History & stats** — More ▸ *History & stats…*: a 10-week watch calendar plus per-channel / per-platform watch-time bars (auto-accumulated every 30 s).
- **Live dashboard v2** — name/game filter, live-first / viewers / name sort, viewer counts + game tags, and an *Auto-open live* toggle: tray toast (clickable) + chime + the favorite opens in a free slot the moment it goes live.
- **VOD browser v2** — thumbnail grid for Twitch / Kick / YouTube channels with date-range picker (Today, last 3 / 7 / 30 days, 6 months, year, all time, or a custom from/to window), duration min/max filter, and newest / views / longest sort.
- **Chrome-hide fix** — the pinned **×** close button now fades out with the rest of the slot chrome (mouse motion reveals it again), instead of staying on screen.

## Playback pack

- **Speed defaults v2** — per-video memory still wins; otherwise a video opens at its **channel's** default (slot ⚙ ▸ *Default* ▸ Channel), then its **platform's** (⚙ ▸ Default ▸ All YouTube/Twitch/Kick, or Settings ▸ Playback speed), then the global default. Live streams never get a speed. **Shift+wheel** over any slot nudges its speed (0.05× steps, Settings); `Speed ±fine step` is bindable.
- **YouTube past 2×** — speeds above 2× (up to 4×) apply straight to the embed's video, and are kept there.
- **YouTube native player (HLS-direct), optional** — Settings ▸ Playback extras ▸ *YouTube player* (off / live streams / whenever offered) or per slot ⚙ ▸ *Player*. When YouTube hands out a playable HLS stream, the slot uses Deck's native player (real speed, mixer volume, EQ, seek preview, frame step, skip silence). Deck checks a real segment first; anything YouTube refuses stays on the embed automatically (and a refusal is remembered for 30 min so loads aren't slowed). Note: as of now YouTube offers HLS only for live streams and signs their segments so that only its own player can fetch them (403), so in practice this mode currently falls back to the embed.
- **A-B loop** — `I` sets the start, `O` the end and starts looping, `Shift+O` clears; also ⚙ ▸ *Loop*. Remembered per video / VOD and restored when it reopens; shown as a pill and on the native seek bar. Works on native players, YouTube embeds, the Twitch player API and the YouTube page player.
- **Frame step** — on a paused native player `,` / `.` step one frame (frame rate measured while playing); while playing they still change speed. `Shift+,` / `Shift+.` step on any VOD — embeds emulate it with a one-frame seek. (Shifted punctuation shortcuts now fire; old `shift+<` bindings still work.)
- **Skip silence** — Settings ▸ Playback extras: native players speed through quiet parts (threshold, minimum length and speed configurable).
- **SponsorBlock** — YouTube sponsor / self-promo / interaction segments (categories configurable) are skipped automatically with an *Undo* toast, or offered as a *Skip* button. Only a 4-character hash prefix of the video id is sent to sponsor.ajay.app.
- **Quality ladder** — ⚙ ▸ Quality ▸ `1080›720›480` (or Settings, for every slot): the bandwidth guard, stalls and the measured bandwidth step a slot down one rung (badge `Q↓720`) before any pause, and it climbs back one rung at a time when there is room.
- **Queue pre-buffer + gapless** — the next queue item loads muted in a hidden player shortly before the end (lead time configurable); at the end that already-loaded player moves into the slot (`moveBefore`, no reload), so it starts in well under a second. Native players adopt the buffered `<video>`.
- **Crossfade** — Settings ▸ Playback extras: 0.5–3 s equal-power crossfade between queue items (native audio graph or the embed's volume).
- **Stats overlay** — `Alt+I` on every slot: player type, resolution / fps, HLS level + bitrate + bandwidth, dropped frames, buffer ahead, speed, volume, live latency, loop / ladder / SponsorBlock / silence savings.

## Media, windows & audio pack

**Sources**
- **Direct URLs** — paste any `.m3u8` / `.mpd` / `.mp4` / `.mkv` / `.webm` / `.mp3` … link (or a `file://` path) and it plays in the native player: seek preview, speed, EQ, resume. HLS goes through hls.js, DASH through dash.js (bundled, loaded on first use). Sites that check the Referer / User-Agent: **Settings ▸ Direct streams** takes rules like `*.example.com | Referer: https://example.com/ | User-Agent: …` (`*` = every host), or add a Kodi-style suffix to the link: `https://…/live.m3u8|Referer=https://example.com/&User-Agent=Foo`. Deck adds CORS for the stream's hosts so the mixer works; if a host refuses even that, the stream still plays but bypasses the mixer.
- **Media sources** (More ▸ *Media sources…*) — local folders, network shares (`\\server\share`, mapped drives) and **DLNA / UPnP** servers (SSDP discovery + browse). Files stream to the player over Deck's local server with Range support. *Play all* / *Continue* (the folder remembers the last file, each file its position), **Watch for new files** (a watched folder keeps the queue current), **Audiobook mode** (files are chapters; the speed you choose is remembered for the folder).
- **Podcasts & audiobooks** (More ▸ *Podcasts…*, or paste a feed URL into the address bar) — search or paste an RSS feed → episode list with progress → audio-only slot with cover art, speed cycling, ↺15 / 30↻, chapters (from `podcast:chapters`, `psc:` or timestamps in the show notes; ☰ button, next/prev chapter shortcuts), subscriptions with a new-episode check.
- **Kick live chat, natively** — a Kick slot's chat pane is read by Deck itself (Deck's emotes, filters, search, highlight words) instead of Kick's popout page; *Kick's chat ↗* switches to the page when you want to send (Settings can turn the native pane off).
- **Countdown cards** — YouTube premieres / scheduled streams and Twitch schedules for your favorites (checked every ~15 min), plus links you pin: a header chip counts down, a slot holding a premiere gets a card, and when it starts Deck opens it (in that slot or a free one) and notifies you. Twitch streams with **Drops enabled** get a 🎁 pill. (Twitch drop *campaigns* themselves need a signed-in Twitch web session, which Deck doesn't have.)

**Windows**
- **Rotate / flip per slot** — slot ⚙ ▸ Rotate / flip (`Alt+R`, `Alt+Shift+R`), composes with zoom / pan, remembered per video.
- **Always-on-top per window** — slot ⚙ ▸ Window ▸ *PiP on top*, or More ▸ *Windows & displays…* for every PiP / wall / control / pop-out window (PiPs default to on top).
- **Multi-monitor memory** — every window's display, size, maximized state and on-top choice are remembered; the ones that were open come back on the same monitor at the next start (a missing monitor puts the window on the primary display). Toggle in *Windows & displays…*.

**Audio**
- **Master bus** — 5-band EQ, stereo width + balance, K-weighted loudness meter (momentary / short-term / **integrated LUFS**, peak, limiter reduction) with a target line, spectrum and loudness history in the mixer.
- **Per-slot EQ presets** — Flat / Voice / Bass boost / Night mode + your own; **share codes** (`deckeq1.…`) to copy and import. Per-slot **stereo width**.
- **Auto-ducking** — when the active slot has speech (voice-band energy + syllable bursts on native players; live embeds count as speech by default) the other slots drop (−6…−18 dB).
- **Slot leveling** — ReplayGain-style: each native slot's loudness is measured and trimmed to one target (−14…−23 LUFS).
- **Audio router** — master output device, and any native slot to its own device.
- **Ad muting v2** — per-platform sensitivity (off / normal / sensitive / aggressive), unmute delay, an **AD** badge with a timer on the slot, and **Ad history** (More ▸ *Ad history…*).

## Life pack (binge, idle, history, status, tray, notifications, files)

- **Binge v2** — when a video ends, Deck auto-plays the next *unwatched* one from the same channel (Settings → Automation). **Series positions**: where you left each channel's videos/VODs (Ctrl+K → *Continue a series…*). **Intro/recap skip**: per-series ranges (`Ctrl+K → Skip intro for this series…`, e.g. `0-85 recap 720-810`) that jump ahead on native players and YouTube embeds.
- **Idle auto-pause** — pause VODs and local files after 5/15/30/60 min without input (Settings → Automation); live audio is never touched.
- **Per-item settings full** — mute and theater join speed/volume/quality/captions/zoom in per-video memory, with the existing Forget + global off switch.
- **History full-text** — search titles, channels *and notes*; optional **chat-mentions** section (searches chat day-logs, click jumps to the day in Chat logs); day buckets show Today/Yesterday + counts.
- **Compact list density** — Settings → Appearance → List density shrinks library, queue and history rows.
- **Status colors** — 🔴 live / 🔵 VOD / ⚪ video / 🟡 upcoming / ⚫ offline dots on favorite chips, queue, live dashboard and Continue watching (the VOD browser skips them — every card there is a VOD and the dot covered the NEW badge).
- **Tray live indicator** — red dot + `Deck — N live` tooltip; clicking the tray opens the live list.
- **Notifications v2** — live toasts carry **Watch now / Queue** buttons; **quiet hours** + per-channel Always/Never overrides (Settings → Notifications, or right-click a favorite chip).
- **File associations** — double-click `.mp4/.mkv/.webm/.mp3/.m3u8/.mpd/.deckpl` (and friends) to open in Deck; `.deckpl` files import as playlists.
- **Minimized live-pop** — start minimized to tray, pop up only when a favorite goes live (Settings → General).
- **Power / network aware** — pre-buffering pauses on metered connections; the machine stays awake while recording.

## Pack 2 (health, private, containers, offline)

- **Embed health explanations** — slots fail with a named reason and fix hints: **Gone (404)** (deleted/private/region-locked → Library health prunes), **Blocked by owner** (⛔ badge; YouTube gets a **Page player** button that plays via the watch page; Twitch streamer blocks explained), **No response** (Retry, VPN/ad-blocker notes; a Twitch channel whose page loads is flagged as likely owner-blocked), **Ad playing** (AD badge, never an error card). Auto-reload only retries what reloading can fix (no-response/error).
- **Private mode slot** — `/private [N|off]`, palette, shortcut, or More menu: the slot records no watch log, resume, watched marks, recent/URL history, watch-time stats or chat logs. Enabling scrubs that URL from recent/resume/watch-log; the flag sticks to the same item across reloads, never to a new URL. PRIVATE pill on the slot.
- **Cookie containers** — named cookie jars per platform (`persist:deck-<platform>-<name>`): separate sign-in windows per container, per-slot container assignment (used by the YouTube page player), and one-way cookie copy so a container's login can be activated in the players (or the players' login saved into a container). Embed iframes share the main session — the dialog says so.
- **Offline library** — download finished VODs/audio (Twitch via Client-ID token, Kick via page resolve, YouTube via native HLS, any direct file or .m3u8; live and encrypted streams refused with a reason) with progress, then play offline from the app-data folder. Storage manager (sizes, keep, delete, reveal) + **auto-delete watched** setting.

## Pack 3 (performance, highlights, library brain, context)

- **Decoder watchdog** — sustained dropped frames step a slot down the quality ladder (720p → 480p → audio-only for HLS) with a toast, instead of freezing. YouTube embeds (no drop counters) step down when the picture freezes. Settings → Reliability.
- **Auto-highlights** — chat spikes auto-save clips while Highlights is on (needs the clip buffer armed); Highlights list seeks/reveals each moment.
- **Subtitles & multi-audio** — sidecar .srt/.vtt auto-load for local files (SRT converted to VTT in-app, since Chromium <track> renders VTT only), manual picker, OpenSubtitles search (API key), embedded MKV subtitle extraction via ffmpeg, audio-track picker; CC/AUD buttons on the native bar.
- **Clips browser** — top Twitch clips (today/week/month) per followed channel, multiselect to grid or queue.
- **Cross-platform duplicates** — same stream saved as Twitch VOD + YouTube upload (etc.) grouped by title/duration/date; play either copy.
- **Chat stats** — 📊 in the chat header: top chatters, emote leaderboard, messages/minute graph.
- **Toxic-slot quarantine** — URLs loaded both times the window died are quarantined out of auto-load (heartbeat + clean-exit flag); load-anyway/forget in the manager.
- **Diagnostics bundle** — one click copies/saves GPU + driver + displays, redacted settings, logs and per-slot playback stats for lag reports.
- **Network pill** — header shows measured bandwidth (hls.js estimate, live; active thumbnail probe every 20s otherwise; click measures now), warns before heavy walls on slow links.
- **Queue auto-remove** — finished videos leave the Media queue by themselves (Settings → Library, on by default).
- **One hover card** — favorite channels show a single merged card (banner, subscribers, live status, latest uploads); its upload rows click-to-play, drag, and right-click for the full Deck menu.
- **Fullscreen black-screen guard** — pure-black frames count as blank too, but only on a frozen picture (dark scenes and paused videos never trigger; loading players are exempt).
- **Bluetooth/OS-lock auto-pause** — audio device unplugged or screen locked pauses VODs; live keeps playing.
- **Time/location profiles** — walls that switch themselves by time window or labeled network.
- **Custom search engines** — your rows in Ctrl+K (Deck slot or browser).
- **OBS WebSocket** — scenes follow the active slot (template `{n}`/`{label}`), v5 auth, reconnect, test button. Settings → Integrations.

## Pack 5 (DVR, commentary, notes, batch, shuttle, gestures)

- **Live DVR** — pause a live stream and resume behind the live edge; native live video pauses for real, YouTube live uses its DVR window (Twitch/Kick live embeds expose no pause API, so Deck says so). `-Xs · LIVE` pill on the slot jumps back to the edge; catch-up rate cycles 1.25/1.5/2; `/dvr pause|resume|live`, palette, More-menu slot button.
- **Commentary mic track** — arm a microphone (per-device picker, echo-cancellation) and it is mixed into manual/scheduled recordings plus always saved as an isolated `-commentary.webm` stem next to the file. Mic level meters on slots and in the mixer.
- **Timestamped notes** — N drops a note at the current position with the frame showing then (256px JPEG); the notes overlay seeks each one. Highlights, clip markers and notes all copy shareable moment links (`?t=65s`, Twitch VODs get `1h2m5s`).
- **Batch favorites** — FAVORITES → Select ticks chips, then Tag…, Queue, Playlist… or Delete… acts on all of them (tags also land in the notes so search sees them).
- **JKL shuttle** — J/L seek as remapped; double-tap J/L steps the 0.5x–2x speed ladder, Shift+J/L seeks ∓60s, K plays/pauses.
- **Gestures** — right-drag on a slot: circle = PiP, Z = sleep-timer toggle, straight flicks = seek ∓60s / volume ±10 (plain right-clicks still open menus). Touch: horizontal swipe switches slots, two-finger tap toggles theater. Palette toggle.
- **Quarantine auto-expiry** — after an app update every quarantined URL gets one retest instead of staying buried.
- Tests: `node test/qa/qa-pack5.js` (38 checks).

## Pack 6 (slots, sleep, replay, queue, notes, DVR, chapters, chat)

- **Slot finder** - Ctrl+K, type `slot:` plus a name/URL/number to fuzzy-jump to any loaded slot (made for 6+ walls).
- **Per-channel defaults** - speed/volume/quality/captions per channel (slot menu Extras, or the palette manager). Precedence: slot template < channel < per-video memory.
- **Slot template** - save the active slot as the default new slots inherit.
- **Sleep at end + fade-out** - the timer fires at the current video's end; volume ramps down first (configurable seconds). The minute timer fades too.
- **Most-replayed heatmap** - a 5px strip under every slot from your own watch samples; hover previews the frame, click seeks. Daily watch minutes feed the **watch calendar** year view.
- **Storyboard scrub thumbnails** - YouTube hover previews from storyboard tiles, spec cached per video (needs the video to be fetchable; absent silently when rate-limited).
- **Resume preview thumbnails** - Continue Watching rows show the frame where you stopped (non-YouTube; YouTube keeps its thumbnail).
- **Queue history + save-as-playlist** - cleared/finished queues snapshot (last 10) for restore/append; one-tap save to a playlist.
- **Smart queue fill** - toggleable infinite radio: tops up the queue from your most-watched channels when it runs dry.
- **Mirror finder** - dead video? Finds alternate uploads of the same title, play in place.
- **Full-text note search** - every timestamped note searchable; results seek/load, moment links copyable.
- **Disk-backed DVR** - native live timeshifts record the edge to disk (TIMESHIFT file saved on jump-to-live); YouTube paused state persists across restarts.
- **Chapter upgrades** - hover thumbnails on the strip, search box in the chapters modal, silence-split auto-chapters for local/direct files.
- **Chat people** - click any username for a persistent note, replay next/prev search-match jumping, click-to-copy emote panel.
- Tests: `node test/qa/qa-pack6.js` (37 checks, offline).

## Pack 7 (audio, vision, transcripts, AI)

- **Lip-sync + routing shortcuts** - palette and keys for the mixer's per-slot delay (0-500 ms) and stereo/mono/left/right (native players).
- **Night mode** - per-slot soft compression for late hours (mixer NIGHT button + palette).
- **Background audio** - one-tap keep-playing-when-hidden (already the default; now explicit + verified).
- **Hearing test** - six tones, rate loudness, quiet bands get up to ±6 dB personal EQ on every slot.
- **Pro scopes** - per-slot spectrum + L/R vectorscope overlay (native taps).
- **Sleep sounds** - generated rain / brown noise that dies with the sleep timer.
- **Color-vision preview** - protan/deutan/tritan/achroma simulation on the active slot or all (also an accessibility check).
- **Typo-tolerant palette** - one-edit forgiveness (transpositions, extra chars) on top of fuzzy.
- **Calculator** - `=2+2`, `10 km to mi`, `100 USD to INR` (daily cached rates) right in Ctrl+K, Enter copies.
- **YouTube transcripts** - videos only (livestreams refused); fetch chain (direct, instances) plus paste-your-own VTT/SRT/timestamped/plain; search-within with click-to-seek.
- **Watched-folder arrivals** - newcomers also file into a "New arrivals" playlist (toggleable).
- **Recordings calendar** - browse/search/play/reveal every recording by day.
- **Optional AI (your key)** - recap with seekable timestamps, comment mood, vertical picks, quiz — cached per video, key stays local.
- **AI lives in Settings** - Settings → AI: provider presets (OpenCode Go, OpenAI, local Ollama), one-click import from the OpenCode CLI auth, key/base fields, Load-models dropdown, Test button. Palette "AI setup" jumps straight there.
- **Audited palette-only settings** - slot template, sleep fade + sleep-sounds volume, personal EQ, auto-duck, level slots, DVR rate, smart fill, new arrivals, gestures all have Settings rows now (sync on open, Save writes).
- Tests: `node test/qa/qa-pack7.js` (36 checks, offline).
- Tests: `node test/qa/qa-ai-settings.js` (19 checks: Go preset, CLI import, save/sync, session-id stability, header bridge traversal, chat→responses fallback, token floor, format memory, offline model-list failure, bridge transport failure, bogus-key HTTP 401 taxonomy, palette entries).
- **AI via main-process bridge + format fallback** - all AI HTTP runs server-side (no CORS/page-origin failures like the old 'offline?'); chat/completions with automatic /responses fallback per endpoint (needed for some OpenCode Go models), remembered per base URL; OpenCode Go/Zen sends the required stable x-opencode-session header (fixes HTTP 400 MissingSessionID); responses calls use minimal reasoning effort with token floor 16 (thinking models otherwise burn the budget) plus bare retry for providers rejecting the param; errors name the real cause (key rejected 401, rate-limited 429, …). Test uses the on-screen values without committing them.
- **Every setting under a header** - audited the whole dialog; orphaned rows (launch wall, channel preview, Kick chat) grouped under a new 'Live & channels' header.
- **Collapsible Settings sections** - click any header to collapse/expand; states persist across restarts; search still finds rows in collapsed sections.
- Tests: `node test/qa/qa-settings-collapse.js` (9 checks).
- **All-channels covers every favorite** - direct channel favorites plus the channels behind favorited videos/VODs (YouTube resolves via vinfo with automatic backfill); unknown videos are skipped instead of becoming video-id pseudo-channels; case-variant duplicates collapse.
- Tests: `node test/qa/qa-vb-favchannels.js` (9 checks, offline).

## Pack 8 (library table, resurrection, ranker)

- **Library table** - every favorite + Watch Later row in a sortable table (title, channel, duration, views, published, progress, added) with filter, per-row Play/Refresh, and Refresh-stale (re-reads titles, durations, views, dates; only auto-generated labels are renamed).
- **Resurrection digest** - favorites untouched for 6+ months (idle channels, finished-long-ago, never-watched) in a review modal with per-row and bulk prune + Undo; monthly nudge when candidates exist. New favorites get an added date from here on.
- **Watch-next ranker** - "Play this" ordered by recency, your finished-video length fit, channel affinity and in-progress bonuses, each with its reasons; Play, Queue, Queue-all.
- Tests: `node test/qa/qa-pack8.js` (12 checks, offline).

## Pack 9 (AI studio, chat grid, deep search, playback pro)

- **AI chapters** - real chapters for chapterless videos from the transcript, opened in the chapters modal, cached per video.
- **AI glossary** - jargon with one-line explanations per video.
- **AI chapter mood** - per-chapter vibe backed by real timestamped comments (LLM never invents quotes; they are re-attached from the fetch).
- **AI smart search** - natural-language rank over your unwatched library with reasons, Play/Queue actions.
- **AI DJ** - mood-built queue (up to 10) appended with a proper queue report.
- **AI dub preview** - translates the current passage and speaks it (matching-language voice when available), palette stop.
- **Chat grid** - fourth chat layout (per-slot columns) joining tabs/stack/merged in the toggle cycle, persisted.
- **Description search** - full-text over cached + on-demand YouTube descriptions with snippets.
- **Quote search** - "which video said X" across fetched/pasted transcripts, seeks on click.
- **Operators builder** - visual form composing text/tags/live/game/duration filters into the library search.
- **Subtitle auto-sync** - first-speech audio correlation shifts sidecar cues (SRT/VTT → blob swap), offset persists per video and re-applies on attach; refuses absurd offsets.
- **Frame-accurate YouTube stepping** - pause + 1/30s seekTo via the iframe API with immediate position tracking (best effort: the player quantizes to keyframes).
- **Extended speed 0.1–8x** - native players take the full range (JKL ladder extended); embeds take 0.25–4x (verified 2.5x sticks) plus exact-rate palette entry.
- Tests: `node test/qa/qa-pack9.js` (22 checks, offline).

## Pack 10 (AI insight)

- **AI verdict** - one-line worth-it verdict with payoff timestamp that seeks.
- **AI quotables** - 5 exact lines; copy text or copy a moment link.
- **AI clickbait check** - 0-100 title-vs-content score with payoff jump ("never delivers" when apt).
- **AI stance meter** - side, 1-10 one-sidedness, sponsor slant with timestamp.
- **AI checkable claims** - claims only, each with a search link; no verdicts from us.
- **AI papers cited** - deterministic DOI/arXiv extraction first, AI for informal mentions; DOI/arXiv/Scholar links.
- **AI auto-tagger** - topic tags with tick-to-apply into favorite tags + note text.
- **AI playlist namer** - titles untitled piles, saves a one-line description shown in the playlist window.
- **AI keep-or-cut triage** - one-paragraph briefs over the resurrection stale list, with Play/Remove.
- **AI finish-or-drop** - payoff position + keep/drop verdicts for half-watched videos (drop marks finished).
- **AI meaning duplicates** - transcript-similarity groups across different titles, keep-one pruning.
- **AI search follow-ups** - "more like #2 but shorter": #N anchoring plus shorter/longer/newer/same-channel constraints, then LLM re-rank; context chains.
- **AI why-these** - generated one-liners over the top-10 ranker using your taste profile.
- Tests: `node test/qa/qa-pack10.js` (6 checks, offline; live end-to-end verified separately with a real key: accurate verdict + payoff seek).

## Toasts, slot titles

- **Toasts** - every status message slides in top-right (red for failures, green for confirmations), lingers ~4.5s, fades out; rapid progress writes collapse into the final message; click dismisses; duplicates refresh instead of stacking. Implemented as a watcher over the existing status line, so nothing that reads it breaks. Palette: "Notifications: test toast".
- **Slot picker shows titles** - the Play-slot dropdown shows the video title (refreshed when metadata lands), channel as fallback, never a bare id/URL.
- Tests: `node test/qa/qa-toast-slot.js` (11 checks + toast screenshot).

## Fullscreen reliability (YouTube button)

- **Stuck upgrade guard fixed** - after the first YouTube-button fullscreen, a flag never reset so every later one silently stayed iframe-exclusive (no Deck chrome, flaky player buttons). It now resets when the frame takes over, on exit, and on rejection.
- **No rebuilds on transition flashes** - the blank-screen guard skipped its settle window and could rebuild a healthy player mid-transition (losing state, glitching chrome). Probes now wait 2.5s after any fullscreen change; persistent blanks are still caught and repaired.
- **Full unwind on exit** - Deck's exit paths loop until no nested fullscreen level remains (an embed iframe can hold one under the frame).
- Tests: `node test/qa/qa-fs-upgrade.js` (upgrade + unwind + permission; skips YT-driven steps gracefully when embeds are throttled), `node test/qa/qa-fullscreen.js` (12/12 guard recovery).

## Feed cache (stale-while-revalidate)

- **VOD feeds cached persistently** - first pages per channel+tab survive restarts (localStorage, LRU, ~1.8MB cap, 45-min TTL): fresh cache renders instantly with zero fetch, stale cache covers rate-limit failures (marked), misses fetch live. Failed feeds keep their error + retry and gain a "from cache" count in the footer.
- **Live rows** get a 5-min TTL; single-channel views hydrate the same way.
- **Also persisted**: Up Next channel feeds + channel-search results (30-min TTL, restored on boot, saved every minute).
- Already persistent (untouched): vinfo, avatars, transcripts, storyboards, AI results, watch/resume state.
- Tests: `node test/qa/qa-feed-cache.js` (12 checks, offline).
- **Mojibake repair** - three source files carried double-encoded UTF-8 (UTF-8 bytes once misread as Latin-1), so the palette showed `VODs A· 72` etc. All 160 damaged runs repaired to their single intended glyphs (· — – … “ ” ‘ • × → ★ ✓ ▸ ▾ ‹ ⊘ ⏱ ● ═); legitimate characters untouched (verified by decode-failure keep + post-scan).
- Tests: `node test/qa/qa-moji.js` (5 checks + palette screenshot).
- **Palette click/Enter race fixed** - async channel/video results used to replace the list under the cursor (clicks landed on wrong rows, exact commands drowned). Now: hovered lists defer async re-renders, the highlighted row survives re-renders, channel hay no longer parrots the query, exact-named commands pin to the top hit, and the Top-hit + selection survive the sectioned render.
- **Every More-menu action categorized** - late audit files all buttons (including ones parts append after boot) into labeled sections, reusing existing groups and adding Library, Notes, AI, Sources & events, Automation, Tools & more; adds the AI quick-action section; orphan labels removed, id-less buttons get ids (Ctrl+K reachable), menu search/filter keep working.
- Tests: `node test/qa/qa-menu-palette.js` (9 checks: exact command survives floods, Enter runs the visible row, zero root buttons, zero unlabeled sections, AI section, wiring).
- **Per-channel chat visibility** - Hide/Show chat sticks to the channel; unchosen channels follow the global toggle. Applies on slot switch/load, including late-resolving YouTube channels.
- Tests: `node test/qa/qa-chat-memory.js` (9 checks, offline).
- **Chat role badges as icons** - Subscriber/Moderator/VIP/etc. render as compact color glyphs (full name kept in the tooltip); unknown badges keep readable text. Live, replay and popout chats.
- Tests: `node test/qa/qa-badge-icons.js` (12 checks + screenshot).
- **Ad-now badges** - know if a live channel is in ads *before* opening it: a hidden muted probe window runs the real Twitch/YouTube embed and watches the same ad flag the in-slot ad-muter uses (~12s watch, closes itself, zero sound). Fresh results (3-min cache) paint a red `AD` badge on favorite chips, queue rows, the live dashboard and VOD live rows. Triggered by hovering a LIVE chip for ~1s or the palette command "Check live channels for ads…" (sweeps up to 10 live channels in the background with progress). Open channels need no probing at all: loaded slots already detect their own ads every second, and that state mirrors straight onto the chips/queue/dashboard — if a slot is in an ad, its channel badge lights up by itself and clears when the ad ends. Kick unsupported (ads only readable in Twitch/YouTube players).
- **Mixer mute no longer reloads streams** - the mixer `M` button (and volume-0) on Twitch/Kick live slots used to rewrite the embed URL, rebuffering the stream, reconnecting chat and repeating pre-rolls. Now the mute happens inside the player (`deck-slot-mute` bridge, same in-frame technique as the ad-muter): the stream never restarts. The wanted state persists per embed, so late-loading players pick it up, and the ad-muter still restores correctly around it.
- **Drops + viewer count in the slot chrome** - the player watcher also scrapes Twitch Drops availability and concurrent viewers (YouTube: viewers), and they paint as pills (`🎁 Drops`, `👁 31.4K`) in the slot's own pill row next to the AD badge — same logic on live/stream slots, cleared when the info goes away.
- **Mixer tooltips unclippable** - every mixer help tooltip is now an explicit below-placed bubble (was: native `title` promotion), so they always render inside the window through the body-level tip, never cut off at panel edges.
- Tests: `node test/qa/qa-slot-chrome.js` (18 checks, offline: mute bridge + zero src rewrites, Drops/viewers pills show/clear, mixer tips inside viewport).
- Tests: `node test/qa/qa-ad-probe.js` (17 checks, offline: embed builder, cache/TTL, badge paint/hide, slot bridge on/off, sweep, palette, bridge rejection).
- **Queue rows stay single-line** - watched badges used to force queue items to wrap (up to 3 visual rows); now the title shrinks and the badge sits inline, one row.
- **Red bars explained** - the red bar under VOD thumbnails is your resume position; it now has a hover tooltip ("Watched 30% — resume position").


## Themes, density & shortcuts (v25 feature pack)

- **Themes + auto day/night** — Settings ▸ Appearance: 21 themes (Default, Midnight, Ember, Forest, Mono, Slate, Sunset, Ocean, Rose, Crimson, Violet, Teal, Amber, Frost, Sakura, Lime, Copper, Sand, Mint, Day, Paper) plus an auto switcher (by clock 07:00→19:00, or follow the OS light/dark setting) with separate day/night picks. `Alt+T` cycles, `/theme next|<name>`.
- **Density** — Comfortable / Compact / Ultra-compact / Auto (compact below 1000px) for small windows.
- **Font size** — independent of the UI scale (85%–135%), `/font 110`.
- **Accent colour** — a colour picker tints focus rings, active slots and sliders; `/accent #37c871`, `/accent reset`.
- **Health watchdog** — every slot is watched: no embed answer after 22s, a hard 404/410 (YouTube oEmbed / channel page probe) or 401/403 marks the slot and shows a per-slot **Retry** card. With auto-reload on (default) a dead slot is refreshed up to 3 times with backoff, then waits for you. `/retry 2`, `R`.
- **Remappable shortcuts** — Settings ▸ Shortcuts lists 70 in-app commands (`P` screenshot, `Shift+P` burst, `C` save clip, `Shift+C` clip buffer, `B` recording marker, `Alt+B` add to Watch Later, + the v25 set) and 5 global hotkeys (75 rows total); click a binding, press the new combo (Esc cancels, `↺` resets one, the button resets all). Moved-away defaults stay silent so nothing double-fires.
- **URL-bar commands** — type in the URL bar (or `Ctrl+K` palette): `/mute 2` `/unmute 2` `/mute-all` `/unmute-all` `/solo 1` `/solo off` `/focus 2` `/theater [N]` `/layout 4` `/grid reset|handles` `/swap 1 2` `/move 1 3` `/retry N` `/clear` `/mini` `/pip 2 chat` `/pip-follow on|off` `/theme next` `/density compact` `/font 110` `/accent #ff8844` `/sleep 30` `/sleep off` `/preset save NAME` `/preset NAME` `/wall` `/control` `/popout vod|related|history|playlists|queue|library` `/display next` `/window left|right|center|maximize|restore` `/shortcuts` `/help`.
- **Global hotkeys** — Settings ▸ *Global media keys*: MediaPlayPause / MediaNextTrack / MediaPreviousTrack / `Ctrl+Alt+M` (mute all) / `Ctrl+Alt+Shift+M` (mute active slot) work while Deck is behind a game. Bindings are remappable on the same Shortcuts page; keys another app already owns report as unregistered.
- **Custom grid** — drag the right/bottom edge of any slot (handles on by default, `Alt+H` to hide) for uneven splits; per-layout fractions persist, `Alt+G` resets to even.
- **Swap & move** — the per-slot **⇄** button opens Swap/Move/Theater (or use the ⚙ popup); `Alt+X` swaps the active slot with the next one. Swap keeps both streams loaded; Move shifts the rest of the grid along.
- **PiP overhaul** — every slot can have its own PiP window (`/pip 2`), optionally with chat (`/pip 2 chat`), and **PiP follows the active slot** (`Alt+F`, More ▸ *PiP follows active slot*) retargeting as you change slots. `Alt+P` PiPs the active slot, `Alt+Shift+P` with chat, More ▸ *Close all PiP* closes them.
- **Mini player** — `Alt+M` shrinks Deck and shows a transport bar (prev / play-pause / next / mute-all / layout / leave) that follows the active slot.
- **Theater per slot** — `Shift+T` (or the ⛶ button) full-sizes one slot while the header, library and chat stay visible; `T` is still video-only theater.
- **Window snaps** — presets now store the window rectangle and restore it on load (`/preset save NAME`); Settings ▸ Hotkeys & windows (or `/window left|right|center`) snaps the window or restores the saved position.
- **Second window** — More ▸ *Open video wall window* mirrors your slots (muted by default, audio toggle on the wall) on the secondary monitor; *Open control deck window* is a compact remote (slots, send URL or `/command`, transport/mixer, presets, live status).
- **Pop-out panels** — drag the VOD browser's header past the window edge and release: it tears off into its own native window — drag that to any display, it works fully from there (Play loads into Deck slots, queue edits share live storage). Same for Up-next, History & stats, Playlists, Media queue and Library via the palette (`Pop out: …`) or `/popout vod|related|history|playlists|queue|library`. Window position is remembered per panel; `/display next|wall|control` (or the ⧉ Display button in each panel bar) jumps a window to the next display; pin any panel on top from its bar.

## Tests

```bash
npm test        # full e2e suite (Playwright driving the real app)
npm run smoke   # fast runtime smoke for the v25 feature pack
node test/verify/verify-v26.js      # v26 feature-pack verification (34 checks, isolated profile)
node test/qa/qa-verify-fixes.js     # QA-fix regression checks (39 checks)
node test/qa/qa-all.js              # click-every-control sweep (report in test/output/qa-run/)
node test/qa/qa-capture.js          # screenshot + recording hold only the player (overlay must not appear)
node test/qa/qa-watched.js          # watched badges, multi-link paste, compact Continue watching
node test/qa/qa-ytid.js            # pasted YouTube links play; owner-blocked embeds switch to the YouTube page player
node test/qa/qa-uploads.js         # no Shorts in Up Next; "N new" badges: last 7 days, under 5% watched (network)
node test/qa/qa-queue-tips.js      # Add current = focused slot; drag anything into the queue; media-card tooltips (network)
node test/qa/qa-views.js           # view counts + live viewers: Up Next, hover cards, favorite chips, live dashboard (network)
node test/qa/qa-spotify-connect.js # Settings → Connect Spotify: wrong-ID message in the dialog, typed ID used (no browser opened)
node test/qa/qa-v27-a.js           # VOD browser (search, tabs, range, sort, NEW, pages, queue), settings, fullscreen, minimize, More search, palette (network)
node test/qa/qa-v27-b.js           # Up Next channels you watch, right-click menu, playlists, live Continue, theme/accent, chat theme, follow check (network)
node test/qa/qa-v28.js             # palette arrow keys, VOD browser Random + Shuffle, YouTube/Twitch/Kick icons, tooltip alignment — live + VODs on all 3 platforms (network; Twitch VODs use the Client-ID from your real settings, never sign-in tokens)
node test/qa/qa-v29.js             # icon spacing, find any channel (URL bar / Ctrl+K / library / dashboard), rules v2, ad muting, muted VOD parts, end actions, auto-theater, binge, finish threshold, workspaces, stack/sidebar, touch mode, merged live chat + ping, chat pop-outs, history search (network)
node test/qa/qa-vb-live.js         # VOD browser "Live now": live YouTube / Twitch / Kick channels show their current stream(s); offline shows none (network)
node test/qa/qa-vb-all.js          # VOD browser "All channels": one mixed list from every favorite channel — sorts, tabs, range, filter, pages, live strip (network)
node test/qa/qa-yt-comments.js     # YouTube comments: chat panel tab, Top/Newest, more, replies, search, timestamps seek, Comments window, hover count — site + API key (network)
node test/qa/qa-item-settings.js   # per-video / VOD / stream memory: speed (Deck + in-player), volume — YouTube, Twitch & Kick VODs, live; Forget; off switch (network)
node test/qa/qa-fullscreen.js        # fullscreen never blank: YouTube ⛶ reproduction, synthetic blank/vanished player, healthy = untouched, every player type (network)
node test/qa/qa-convenience.js       # convenience pass: copied-link chip, empty-slot actions, channel name + Enter, URL select-on-focus, chat filters button, quick speeds, queue rail, Escape
node test/qa/qa-live-viewers.js      # live viewer counts stay current: key-free Twitch/Kick counts in slots, chat, queue, favorites, VOD browser; in-place repaint, hidden when a stream ends, Settings interval (network)
node test/qa/qa-yt-live-badge.js [@handle]  # YouTube LIVE badges survive rate limits: /live page alone proves live, a blocked check is "unknown" never OFF (needs a live channel; default @hutch)
node test/qa/qa-twitch-vod-chat.js # Twitch VOD chat replay loads and follows seeking — with and without a Twitch Client-ID (network)
node test/qa/qa-upnext.js           # Up Next fills with a same-channel / other-channel mix (network)
node test/qa/qa-media-pack.js       # direct URLs (header rules, Kodi pipe, HLS/DASH/mp4), folders + watch + resume, DLNA (mock), podcasts + chapters, countdown cards, Kick native chat (ONLY=direct,folder,dlna,podcast,events,kick)
node test/qa/qa-windows-pack.js     # rotate/flip, PiP always-on-top, monitor-fit logic, reopen-at-start
node test/qa/qa-life-pack.js        # life pack: binge v2, series pos/skips, idle pause, per-item mute/theater, history notes+chat, density, status colors, tray, quiet hours, playlist import, bridges (offline)
node test/qa/qa-pack2.js            # pack 2: health explanations, private slots, cookie containers, offline downloads + auto-delete (offline; loopback media server)
node test/qa/qa-ctx-queue.js        # right-click Add to Media queue from detached windows (panels/wall) lands on main; queue panel play/remove/clear/reorder; no clobber (offline)
node test/qa/qa-pack3.js            # pack 3: decoder decide, spikes, dupes, chat agg, quarantine, redaction, bundle, net/BT, profiles, engines, OBS mock handshake, subs, clips (mostly offline)
node test/qa/qa-pack4.js            # pack 4: live network probe/pill, queue auto-remove watched, mixer layout, fullscreen black guard, merged-card rows (offline + thumbs)
node test/qa/qa-chat-memory.js     # per-channel chat show/hide memory (offline)
node test/qa/qa-badge-icons.js      # chat badges as icons (offline + screenshot)
node test/qa/qa-menu-palette.js      # palette race + menu categories (offline)
node test/qa/qa-moji.js               # encoding repair guard: no mojibake in UI (offline + screenshot)
node test/qa/qa-feed-cache.js           # feed cache TTL/stale/wrappers, single-view hydrate (offline)
node test/qa/qa-fs-upgrade.js            # YT-button upgrade + full unwind (network; skips when throttled)
node test/qa/qa-toast-slot.js          # toast kinds/mirror/collapse/dismiss, slot titles (offline + screenshot)
node test/qa/qa-pack10.js             # AI insight guards, paper refs/urls, palette (offline)
node test/qa/qa-pack9.js              # AI studio guards, chat layout, desc/quote search, ops builder, subs parse, speed/frame guards, palette (offline)
node test/qa/qa-pack8.js              # library table sort/refresh, resurrection prune, ranker order (offline)
node test/qa/qa-vb-favchannels.js     # all-channels from every favorite channel (offline)
node test/qa/qa-settings-collapse.js # collapsible Settings sections with memory (offline)
node test/qa/qa-pack7.js            # pack 7: lip-sync/routing/night/bg-audio, hearing EQ, scopes, sleep sounds, color-vision, typo fuzzy, calculator, transcripts, arrivals, recordings calendar, AI (offline)
node test/qa/qa-pack6.js            # pack 6: finder/defaults/template, sleep fade, heat/storyboard/calendar, queue history+smart+mirror, note search, DVR disk, silence chapters, chat people (offline)
node test/qa/qa-pack5.js            # pack 5: Live DVR math, commentary constraints/stem, notes/moment links, batch favorites, JKL shuttle, gestures, quarantine expiry (offline)
node test/qa/qa-chapters.js          # chapters strip follows playback (synthetic frame, offline)
node test/qa/qa-vb-range.js          # VOD browser ranges: Today, Last 3 days, Custom from/to (incl. stale-continuation recovery)
node test/qa/qa-audio-pack.js       # master EQ/width/LUFS, presets + codes, auto-duck, slot leveling, output routing, ad muting v2 (ONLY=master,presets,duck,level,route,ads)
node test/qa/qa-playback-pack.js    # speed defaults + Shift+wheel, YouTube >2× / native fallback, A-B loop, frame step, skip silence, SponsorBlock, quality ladder, queue pre-buffer + gapless + crossfade (Kick + YouTube), stats overlay (network; ONLY=speed,ab,stats,silence,ladder,sb,ytn,queue,queue-yt)
```

Set `DECK_EXE=dist\win-arm64-unpacked\Deck.exe` to run the `test/qa/` suites against the packaged build. Screenshots and reports go to `test/output/` (git-ignored).

All suites use isolated profiles (`test/.tmp-profile`, `test/.tmp-smoke`, …) so real Deck data is untouched. Note: the pin test needs Deck to reach the OS foreground — if another app is actively in front (e.g. a video), that part reports SKIP instead of failing; re-run when idle. Under heavy embed load a keypress can occasionally be dropped; the suite retries that one press.


## How it works

- `main.js` — the Electron main process. Opens the app window and runs a tiny local server on `localhost` (a random free port) to serve the UI. Twitch's embedded player checks that the page's domain matches a `parent` parameter, so serving over `http://localhost` (instead of a `file://` path) is what makes Twitch links work.
- `renderer/index.html` — the actual UI (markup, styles and logic in one page). It is **generated** from `renderer/src/` — see below.

## Editing the UI (`renderer/src/`)

`renderer/index.html` is assembled from small files, joined byte-for-byte in the order listed in `renderer/src/manifest.json`:

- `renderer/src/html/` — page skeleton: head, header + More menu, stage (queue, slots, chat), panels/controls/library, dialogs, Settings.
- `renderer/src/css/` — styles, in cascade order (later files override earlier ones).
- `renderer/src/js/` — the app script. All parts run inside **one** wrapper function (`00-iife-open.js` … `99-iife-close.js`), in numbered order, so they share variables and later parts may extend earlier ones. Keep that order; a part is always complete statements.

Workflow: edit a part, then `npm start` / `npm test` / `npm run dist` rebuild automatically (or run `npm run build:renderer`).

- `npm run check:renderer` — fails if `index.html` doesn't match the parts (used by the release workflow).
- The build refuses to overwrite `index.html` if it was edited by hand since the last build — move the edit into `renderer/src/` instead (or `--force` to discard it).
- `npm run where -- 12345` — maps a line number from DevTools / an error (which point at `index.html`) to `renderer/src/<part>:<line>`.

## Project layout

```
main.js, preload.js      Electron main process + preload bridge
main-modules/            main-process features: YouTube channel browsing, follow via the sites, chat theming, YouTube live chat reading, YouTube comments, ad muting + speed inside players, fullscreen paint check, chat pop-outs, public Twitch reads
renderer/index.html      generated UI page (do not edit — see renderer/src/)
renderer/src/            UI source parts + manifest.json
renderer/vendor/         hls.min.js
scripts/                 build-renderer.js, theme-pass.js (one-time colour → theme-variable pass)
assets/icons/            app / tray icons
build/                   installer icon + electron-builder afterPack hook
test/                    e2e.js, smoke, audits; verify/, qa/, exe/ suites; output/ (reports)
notes/                   personal notes (not used by the app)
.github/workflows/       release workflow
```

## Chat

A chat panel sits alongside the video. Click "Hide"/"Show" in its header to toggle it (your choice is remembered).

- **Twitch channels** (live) show real Twitch chat.
- **YouTube** shows YouTube's live chat — this only has content when the video is an active livestream; for a regular video YouTube's own embed will say chat isn't available.
- **Twitch VODs and clips** don't have a chat panel — Twitch's replay chat needs the channel name, which isn't part of a VOD/clip URL, so a short explanation is shown instead.

## Limitations

- Both YouTube and Twitch require using their own embedded players and chat widgets (there's no supported way to pull raw video streams or chat data outside their official embeds), so this app is a native shell around those embeds rather than a from-scratch implementation.
- Some Twitch VODs/channels may still block certain embed contexts depending on the streamer's settings. The watchdog detects a hard 404/410 and embeds that never answer, but a streamer-side "embed blocked" page renders inside the embed itself and is invisible to Deck — those show up as *No response* after ~22s, with a Retry button.
- Global hotkeys are exclusive at the OS level: if another app already registered the same accelerator (or Deck is running as admin while the other app is not), that binding reports as unregistered.
