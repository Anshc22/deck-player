// Canonical machine definitions + the inventory of every implicit state
// machine found in Deck. Definitions are pure data: no DOM, no Electron, no
// side effects, so the renderer and the main process can share them and tests
// can validate them without launching the app.
//
// `machines` holds the machines that are now explicit and authoritative.
// `inventory` records the rest so an agent can find, prioritise and migrate
// them without re-reading 300 files. Keep `status` honest: only machines whose
// transitions actually go through DeckStateMachines are `explicit`.
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckStateMachineCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const RESET_YT = () => ({ attempts: 0, code: null, reason: '', frame: null, slot: -1, id: '' });

  // A YouTube slot moves through embed -> bounded retry -> page player or a
  // stable recovery card. `attempts` lives in context, never in a timer field.
  const youtubeEmbed = {
    id: 'youtube.embed',
    label: 'YouTube embed recovery',
    owner: 'renderer/src/js/34-youtube-page-fallback.js',
    docs: 'One machine per slot owner. ERROR is classified once into a numeric code; strings from the watchdog are accepted too. RETRY is bounded to two attempts; owner-blocked failures continue in the page player; BLOCK keeps the recovery card until an explicit reset.',
    initial: 'embed',
    context: RESET_YT,
    final: ['blocked'],
    states: {
      embed: {
        label: 'Embedded player',
        description: 'The YouTube iframe is the current player.',
        on: {
          RETRY: {
            to: 'retrying',
            assign: (ctx, payload) => ({ ...ctx, attempts: ctx.attempts + 1, code: payload?.code ?? ctx.code, reason: payload?.reason || ctx.reason, frame: payload?.frame ?? ctx.frame, slot: payload?.slot ?? ctx.slot, id: payload?.id || ctx.id })
          },
          BLOCK: {
            to: 'blocked',
            assign: (ctx, payload) => ({ ...ctx, code: payload?.code ?? ctx.code, reason: payload?.reason || ctx.reason, frame: payload?.frame ?? ctx.frame, attempts: Number.isFinite(payload?.attempts) ? payload.attempts : ctx.attempts })
          },
          RESET: { to: 'embed', assign: RESET_YT }
        }
      },
      retrying: {
        label: 'Retrying embedded player',
        description: 'A bounded retry timer owns the next rebuild; leaving the state clears it.',
        on: {
          RETRIED: { to: 'embed' },
          BLOCK: {
            to: 'blocked',
            assign: (ctx, payload) => ({ ...ctx, code: payload?.code ?? ctx.code, reason: payload?.reason || ctx.reason, attempts: Number.isFinite(payload?.attempts) ? payload.attempts : ctx.attempts })
          },
          RESET: { to: 'embed', assign: RESET_YT }
        },
        // 800 ms after the first failure, 2 s after the second. The renderer
        // attaches `run` to rebuild the iframe; the definition stays pure.
        after: { delay: ctx => ctx.attempts <= 1 ? 800 : 2000, to: 'embed' }
      },
      blocked: {
        label: 'Recovery exhausted',
        description: 'Two retries failed, or the owner refuses embeds and the page player was unavailable.',
        final: true,
        on: { RESET: { to: 'embed', assign: RESET_YT } }
      }
    }
  };

  // The persisted state string stays the job's public state (renderers and
  // jobs.json depend on it). The machine adds legal transitions and one
  // authority for every write.
  const transcriptionJob = {
    id: 'transcription.job',
    label: 'Transcription job',
    owner: 'main-modules/transcription.js',
    docs: 'queued -> preparing -> transcribing -> complete. Pause, cancel and failure are recoverable; complete is terminal. Every job.state write in TranscriptionService goes through this machine.',
    initial: 'queued',
    context: () => ({ engine: '', phase: '' }),
    final: ['complete'],
    states: {
      queued: {
        label: 'Queued',
        on: {
          BEGIN: { to: 'preparing', assign: (ctx, p) => ({ ...ctx, phase: p?.phase || 'Preparing audio' }) },
          PAUSE: { to: 'paused' },
          CANCEL: { to: 'canceled' },
          INTERRUPT: { to: 'paused' },
          FAIL: { to: 'failed' }
        }
      },
      preparing: {
        label: 'Preparing',
        on: {
          PREPARE: { to: 'preparing' },
          TRANSCRIBE: { to: 'transcribing' },
          PAUSE: { to: 'paused' },
          CANCEL: { to: 'canceled' },
          INTERRUPT: { to: 'paused' },
          FAIL: { to: 'failed' }
        }
      },
      transcribing: {
        label: 'Transcribing',
        on: {
          PREPARE: { to: 'preparing' },
          TRANSCRIBE: { to: 'transcribing' },
          COMPLETE: { to: 'complete' },
          PAUSE: { to: 'paused' },
          CANCEL: { to: 'canceled' },
          INTERRUPT: { to: 'paused' },
          FAIL: { to: 'failed' }
        }
      },
      paused: {
        label: 'Paused',
        on: { RESUME: { to: 'queued' }, RECOVER: { to: 'queued' }, CANCEL: { to: 'canceled' }, INTERRUPT: { to: 'paused' } }
      },
      canceled: {
        label: 'Canceled',
        description: 'In Deck, Cancel is a labelled pause: completed sections stay resumable.',
        on: { RESUME: { to: 'queued' }, RECOVER: { to: 'queued' } }
      },
      failed: {
        label: 'Needs attention',
        on: { RESUME: { to: 'queued' } }
      },
      complete: {
        label: 'Transcript ready',
        final: true,
        on: {}
      }
    }
  };

  const legacyTranscription = { done: 'complete', complete: 'complete', error: 'failed', failed: 'failed', cancelled: 'canceled', canceled: 'canceled', queued: 'queued', preparing: 'preparing', transcribing: 'transcribing', paused: 'paused' };
  function normalizeTranscriptionState(value) {
    return legacyTranscription[String(value || '')] || 'paused';
  }

  // Every machine found by the state audit. `risk` is user-visible damage x
  // likelihood, not code size. `status` flips to `explicit` only when all of
  // its writes go through DeckStateMachines.
  const inventory = [
    { id: 'player.transport', label: 'Slot transport / play-pause', area: 'playback', risk: 'critical', status: 'implicit', owner: 'renderer/src/js/17-shortcuts-changelog-logs.js:162', note: 'pausedGlobal + per-slot userPaused + bwPaused + DOM aria + Space handlers; a load during a global pause autoplays.' },
    { id: 'queue.advance', label: 'Queue advance / autoplay offer', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/06-slot-quality-bandwidth-popup.js:443', note: 'ytQueueIndex written in 50 places; no re-entrancy token; a background ended can hijack the active slot.' },
    { id: 'youtube.embed', label: 'YouTube embed error -> retry -> page player', area: 'playback', risk: 'high', status: 'explicit', owner: 'renderer/src/js/34-youtube-page-fallback.js', note: 'Adopted. Also fixes watchdog string reasons being read as numeric error codes.' },
    { id: 'sleep.timer', label: 'Sleep timers (minute, at-end, idle, fade, per-slot)', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/82-sleep-fade.js:36', note: 'An unhooked timeout can fire after cancel/re-arm; fade leaves volume at 0; atEnd can be entered on a closed slot.' },
    { id: 'health.watchdog', label: 'Slot health watchdog', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/16-health-watchdog.js:2', note: 'Dismiss now exits to dismissed and suppresses reprobes; five badge writers and the shared attempts budget remain.' },
    { id: 'youtube.clock', label: 'YouTube playback clock', area: 'playback', risk: 'high', status: 'implicit', owner: 'renderer/src/js/54-playback-pack.js:16', note: 'PB.yt and slot.ytTime are written by two message handlers; reading position mutates state.' },
    { id: 'resume.point', label: 'Resume / continue-watching', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/10-resume-oauth-local-files.js:56', note: 'Many writers, last-write-wins; a 3 s poll can overwrite a newer seek.' },
    { id: 'ad.mute', label: 'Ad mute / background mute', area: 'playback', risk: 'medium', status: 'implicit', owner: 'main-modules/player-ads.js:49', note: 'Renderer _bgMuted and main userMute can outlive the slot.' },
    { id: 'native.session', label: 'Native (mpv) session', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/254-native-playback.js:1', note: 'Start/return spans awaits; a late start overwrites play intent; failed starts leave requests behind.' },
    { id: 'quality.ladder', label: 'Quality ladder / recovery', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/264-quality-recovery.js:1', note: 'Readers mutate the recovery clock; _qCap is shared by the ladder and pool cap.' },
    { id: 'seek.gesture', label: 'Seek gesture / undo history', area: 'playback', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/222-playback-tools.js:16', note: '1.5 s suppression window vs 2 s arm; a slow seek loses its undo entry.' },
    { id: 'continuity.grid', label: 'Grid shrink / stream continuity', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/238-stream-continuity.js:2', note: 'One module boolean + one owner pointer valid only during a synchronous build.' },
    { id: 'connectivity.net', label: 'Connectivity / online grace', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/01-core-state-settings.js:244', note: 'Three different grace windows for the same "online" claim.' },
    { id: 'player.version', label: 'Player update check', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/126-player-update.js:6', note: 'A single busy boolean returns a stale result.' },
    { id: 'player.chrome', label: 'Slot popup / menu chrome', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/111-player-chrome.js:346', note: 'Popup identity spread over DOM nodes and a 700 ms swallow timestamp.' },
    { id: 'player.cursor', label: 'Fullscreen cursor idle', area: 'playback', risk: 'low', status: 'implicit', owner: 'renderer/src/js/110-player-extras.js:12', note: 'Timer + body class with re-arm logic duplicated in three listeners.' },

    { id: 'transcription.job', label: 'Transcription job lifecycle', area: 'jobs', risk: 'high', status: 'explicit', owner: 'main-modules/transcription.js', note: 'Adopted. Persisted state strings are unchanged; transitions and terminality are now enforced.' },
    { id: 'download.job', label: 'Offline download job', area: 'jobs', risk: 'high', status: 'implicit', owner: 'main-modules/offline-dl.js:22', note: 'Cancel is a flag, not an abort; stalled fetch stays downloading; no concurrency cap; memory-only jobs.' },
    { id: 'torrent.automation', label: 'Torrent finish/pause automation', area: 'jobs', risk: 'high', status: 'implicit', owner: 'main-modules/torrent-automation.js:12', note: 'Persisted pause list is cleared before qBittorrent acknowledges resume; errors are swallowed.' },
    { id: 'notification.lifecycle', label: 'Notification popup lifecycle', area: 'jobs', risk: 'high', status: 'implicit', owner: 'main-modules/notification-windows.js:36', note: 'ready/presented/interacting/remaining tuple; a missed resume can freeze a notice forever.' },
    { id: 'torrent.search', label: 'Torrent search / add pipeline', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'main-modules/torrent-browser.js:352', note: 'Trimming can delete the newest running job; cancel never clears running.' },
    { id: 'torrent.stream', label: 'Torrent stream tokens', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'main-modules/torrent-stream.js:64', note: 'One-shot lease, server restart invalidates URLs, stop is advisory while owners exist.' },
    { id: 'engine.install', label: 'Offline engine install lock', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'main-modules/transcription-engine.js:69', note: 'Wait loop has no timeout; lock is cross-process but progress is not shared.' },
    { id: 'ai.protocol', label: 'AI protocol / vision / allowance', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/90-ai-suite.js:220', note: 'Format incumbent is never invalidated; vision-off is session-global; serial image fetch has no failure cache.' },
    { id: 'ai.usage', label: 'AI request ledger', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/ai-usage.js:21', note: 'A missed finish leaves an active request forever.' },
    { id: 'transcription.ui', label: 'Transcription dialog mirror', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/212-local-transcription.js:5', note: 'Web job flags live on a module singleton and survive a dialog close.' },
    { id: 'live.chat', label: 'Live chat reader connection', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/47-live-chat-merged.js:13', note: 'Old sockets schedule a second open; error state is shown while retrying.' },
    { id: 'history.ai', label: 'AI classification batch', area: 'jobs', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/186-history-stats.js:3', note: 'resolving has no finally; one throw disables enrichment for the session.' },
    { id: 'chat.worker', label: 'Chat-log worker', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/chat-logs.js:8', note: '30 s timeout rejects all pending; quit can miss a flush.' },
    { id: 'shared.work', label: 'Shared work worker', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/shared-work.js:10', note: 'A timeout drops the worker and every job with it.' },
    { id: 'async.writes', label: 'Async file write tails', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/async-writes.js:4', note: 'A hung fs write blocks quit forever.' },
    { id: 'session.snapshot', label: 'Session snapshot write', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/session-state.js:6', note: 'A kill mid-write leaves a .tmp with no startup sweep.' },
    { id: 'torrent.health', label: 'Torrent health sampling', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/torrent-health.js:6', note: '1.5 s debounce has no quit flush.' },
    { id: 'torrent.client', label: 'qBittorrent session', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/torrent-client.js:6', note: 'Only 403 triggers re-login; an HTML 200 ban page looks like success.' },
    { id: 'helper.install', label: 'Helper install lock', area: 'jobs', risk: 'low', status: 'implicit', owner: 'main-modules/web-resolve.js:88', note: 'One shared promise for every op; Remove during Install resolves the install.' },
    { id: 'ai.usage.ui', label: 'AI usage dialog refresh', area: 'jobs', risk: 'low', status: 'implicit', owner: 'renderer/src/js/239-ai-usage.js:17', note: 'A busy that never clears stops the ticker.' },
    { id: 'allowance.panel', label: 'Provider allowance panel', area: 'jobs', risk: 'low', status: 'implicit', owner: 'renderer/src/js/244-provider-allowance.js:10', note: 'Updates are dropped while busy; failures are cached for 60 s.' },
    { id: 'download.continuity', label: 'Download handoff', area: 'jobs', risk: 'low', status: 'implicit', owner: 'renderer/src/js/253-download-continuity.js:2', note: 'Two binds can half-persist.' },

    { id: 'vod.browser', label: 'VOD browser', area: 'ui', risk: 'critical', status: 'implicit', owner: 'renderer/src/js/39-vod-browser.js:20', note: 'Open is only a CSS class; loading and pressId can stay true forever; filters have two sources of truth.' },
    { id: 'chapters.inline', label: 'Inline chapter panel', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/255-chapter-browser.js:46', note: 'state.stale is never set true but gates Retry; pool.running can go negative; the panel rebinds to the active slot.' },
    { id: 'chapters.window', label: 'Chapter pop-out bridge', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/270-chapter-window.js:2', note: 'Un-guarded status can re-detach after docking; one close reason slot; old window survives a replacement.' },
    { id: 'vod.history', label: 'VOD back/forward history', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/274-vod-navigation.js:2', note: 'searchPlatform is not captured; rapid presses are dropped; Back can reopen a closed panel.' },
    { id: 'settings.save', label: 'Settings save / commit / review', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/01e-settings-save.js:4', note: 'Any deckWarn during the save window fails an unrelated save; Undo can report success against an already-running save.' },
    { id: 'multiview', label: 'Multiview latency / shield / groups / audio', area: 'ui', risk: 'high', status: 'implicit', owner: 'renderer/src/js/163-multiview-sync.js:110', note: 'AF.pending deadlock; one global group lock; stale group last-state after a media change.' },
    { id: 'panels.detached', label: 'Detached panel windows', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/52-panel-windows.js:117', note: 'saveQueue is a no-op in panels; slot mirror ignores mute/label; debounce can starve a repaint.' },
    { id: 'website.slot', label: 'Website slot', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/187-website-slot.js:143', note: 'Late guest events can rewrite the wrong slot; three notice flags; restoreSent is one-shot.' },
    { id: 'menu.exclusive', label: 'Menu exclusivity', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/172-menu-exclusive.js:85', note: 'A native select carve-out can suppress the next outside press.' },
    { id: 'watch.room', label: 'Watch-together room', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/148-social-watch.js:8', note: 'A failed connection leaves WT.room set; closing the dialog does not leave the room.' },
    { id: 'settings.shell', label: 'Settings shell / collapse', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/src/js/102-settings-shell.js:82', note: 'Collapse is dead by design collision; pinned selection can jump to the first section.' },
    { id: 'tooltip.preview', label: 'Tooltip + hover preview', area: 'ui', risk: 'medium', status: 'implicit', owner: 'renderer/shared/tooltips.js:125', note: 'A teardown throw orphans a preview; body-wide observer hides tips on unrelated class changes.' },
    { id: 'pin.mini', label: 'Pin / mini / live status', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/05-pin-mini-live-refresh.js:3', note: 'Out-of-order async paint can invert the icon; live check lock has no timeout.' },
    { id: 'onboarding', label: 'Onboarding + import wizard', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/190-pack-new2.js:1040', note: 'Backdrop dismissal does not mark the tour done; step is a closure.' },
    { id: 'workspace.switch', label: 'Workspace switch / expand', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/224-workspaces-references.js:2', note: 'A busy switch reports success; fire-and-forget seek intervals race the new workspace.' },
    { id: 'palette.mirror', label: 'Palette <-> More-menu mirror', area: 'ui', risk: 'low', status: 'implicit', owner: 'renderer/src/js/146-menu-palette-parity.js:133', note: 'Append-only membership; index-based restore can permute.' }
  ];

  const byId = new Map(inventory.map(row => [row.id, row]));
  function find(id) { return byId.get(String(id)) || null; }
  function explicitIds() { return inventory.filter(row => row.status === 'explicit').map(row => row.id); }
  function gaps(risk) { return inventory.filter(row => row.status !== 'explicit' && (!risk || row.risk === risk)); }

  return { machines: { youtubeEmbed, transcriptionJob }, inventory, find, explicitIds, gaps, normalizeTranscriptionState };
});
