# Deck state machines

Status: implemented 2026-11-09. Scope: playback, background jobs and UI flows.

## Why this exists

Deck grew ~300 renderer parts and ~100 main modules. Many behaviours that are
really state machines were encoded as scattered booleans, strings, `Map`s,
`setTimeout` handles and CSS classes. The audit found **54 distinct machines**.
The common failure shape was always the same:

- several writers for one fact (`state`, `loading`, `pending`, `presented`);
- readers that mutate state (`qualityRecoveryAllowed`, `pbPos`);
- timers not owned by the state that scheduled them;
- terminal states that can still be overwritten;
- cancel flags that are advisory, not abortive;
- a state entered but never exited (dismiss keeps `blocked`, hover pause never
  resumes, `resolving` never clears).

## What was added

| File | Role |
| --- | --- |
| `renderer/shared/state-machine.js` | Dependency-free kernel: declarative states, guarded transitions, state-owned timers, registry, event log, DOM mirror, snapshot/report API. |
| `renderer/shared/state-machine-catalog.js` | Pure definitions for the adopted machines plus the full inventory of implicit machines found by the audit. Shared by renderer and main. |
| `renderer/src/js/34-youtube-page-fallback.js` | Adopted `youtube.embed`. Also fixes string reasons from the watchdog being parsed as numeric codes. |
| `renderer/src/js/16-health-watchdog.js` | Dismiss is now a real `dismissed` state: the watchdog stops re-probing and auto-reloading, a fresh player error re-shows the card, and a replaced element is watched again. |
| `main-modules/transcription.js` | Adopted `transcription.job`. Every `job.state` write now goes through one transition function; persisted strings are unchanged. |
| `renderer/src/js/276-state-machines.js` | Palette command **Diagnostics: state machines…** showing live machines, recent transitions and catalogued gaps. |
| `test/qa/qa-state-machine-core.js` | Kernel, definition and catalog tests (13 checks, including the default clock). |
| `test/qa/qa-transcription-state-core.js` | Service-level transition tests (4 checks). |
| `test/qa/qa-state-machines-ui.js` | Silent Electron regression (4 checks): inspector, main-process machine IPC, Dismiss across ticks, fresh error re-show. |

## Kernel API

```js
const machine = DeckStateMachines.create({
  id: 'download.job:' + id,          // unique live id
  label: 'Offline download',
  initial: 'queued',
  context: () => ({ attempts: 0 }),
  states: {
    queued:  { on: { START: 'downloading', CANCEL: 'canceled' } },
    downloading: {
      on: {
        PAUSE: { to: 'paused', assign: (ctx, event) => ({ ...ctx, at: event.at }) },
        DONE: 'done',
        FAIL: 'failed'
      },
      after: { delay: 120000, to: 'failed', run: ctx => ctx.onTimeout?.() }
    },
    paused: { on: { START: 'downloading', CANCEL: 'canceled' } },
    canceled: { on: {} },
    done: { final: true, on: {} },
    failed: { on: { START: 'queued' } }
  }
});
```

Core operations:

| Call | Behaviour |
| --- | --- |
| `send(event, payload)` | Runs the first matching guarded transition. Returns `{ ok, changed, state, previous, context, event }`. An illegal event returns `{ ok:false, illegal:true }` and is recorded; it never throws. |
| `can(event, payload)` | Side-effect-free check used by menus/buttons. |
| `matches('a','b')` | Current-state test. |
| `on(fn)` | Per-machine subscription; returns an unsubscribe. |
| `snapshot()` | `{ id, label, state, previous, since, ageMs, final, transitions, context, history }`. |
| `setContext(patch)` | Merge display/telemetry context without changing state (for example the current phase). |
| `mirror(machine, element, opts)` | Mirrors `data-state`, `data-final`, `aria-busy`, `title`, `text`, `className` from one write path. |
| `reset()` / `destroy()` | Restart at the initial state / clear timers and unregister. |

Registry (agent/automation surface):

```js
window.DeckStateMachines.list();       // live snapshots
window.DeckStateMachines.report();     // snapshots + bounded event log
window.DeckStateMachines.get(id);      // one machine
window.DeckStateMachines.log(40);      // recent transitions, illegal events, errors
window.__deck25.stateMachines();       // renders the full report, including main-process machines
```

Main-process machines are returned by
`window.deck.transcription({ action: 'machines' })` along with the same
catalog. No new IPC channel was needed.

## Adopted machines

### `youtube.embed`

Owner: `renderer/src/js/34-youtube-page-fallback.js`.

```
embed --RETRY--> retrying --AFTER(800/2000ms)--> embed
                 |  `--BLOCK--> blocked
                 `--RESET--> embed
embed --BLOCK--> blocked
blocked --RESET--> embed
```

- One machine per slot owner, keyed by a `WeakMap`, destroyed on slot close.
- `attempts`, `code`, `reason`, `frame`, `slot` and `id` live in context.
- Leaving `retrying` clears its timer, so a slot switch or manual retry cannot
  rebuild a different player.
- `deckYtErrorCode()` accepts both vocabularies: `onError` numbers and watchdog
  reasons (`owner-blocked` → 150, `gone` → 100, `no-response`/`error`/`media` → 5).
  This fixes the case where `Number('owner-blocked')` became `NaN`, skipped the
  page-player fallback, and replaced the real reason with `youtube-error`.
- `window.__deck25.youtubeRetryState(i)` still returns
  `{ attempts, pending, code }` (existing tests and the slot UI depend on it).
- Verified with real playback: `qa-youtube-retry-ui.js` 9/9 and
  `qa-youtube-page-fallback-ui.js` 4/4 on 2026-11-09, including bounded
  attempts, pause/mute/speed restoration, stale-frame rejection, the watchdog
  path, and owner-blocked page-player fallback.

### `transcription.job`

Owner: `main-modules/transcription.js`.

```
queued -> preparing -> transcribing -> complete
  |          |              |
  +----------+--------------+--> paused -> queued (RESUME/RECOVER)
  |          |              +--> canceled -> queued (RESUME/RECOVER)
  |          |              +--> failed -> queued (RESUME)
  +----------+--------------+--> paused (INTERRUPT on app close)
```

- `TranscriptionService.transition(job, event, patch)` is the only writer of
  `job.state`; `job.state` is still persisted for compatibility.
- `complete` is terminal. A late worker cannot overwrite it with `failed`.
- A worker that loses the race with Pause/Cancel refuses `BEGIN` and aborts
  instead of changing state back to `preparing`.
- Persisted jobs are adopted at their stored state (`state:` option); legacy
  strings are normalized (`done` → `complete`, `error` → `failed`,
  `cancelled` → `canceled`).
- `remove()` removes every job with the same id and destroys its machine.

### Health watchdog dismiss (state hygiene)

`wdDismiss(i)` now sets `state: 'dismissed'`, clears the slot-specific status
line and hides the card/badge. `wdTick` skips dismissed slots, while `load`,
`playing` and `loadeddata` still clear it to `ok`, and a fresh `error`/
`stalled` event still re-shows the card. A replaced element calls
`wdAttach` → `wdSoftReset`, so new media is watched normally. This removes the
old loop where Dismiss only removed the DOM node and the next 4 s tick put the
card back.

### Health watchdog probe exit

The old `r.ok && st.state === 'gone'` branch could never run because `gone` is
a reason, not a state. A blocked/gone slot whose probe answers again now clears
to `ok`.

## Every implicit machine found

The machine-readable list is `DeckStateMachineCatalog.inventory`. The inspector
shows it live. Risk means user-visible damage × likelihood.

### Critical / high

| ID | Machine | Status |
| --- | --- | --- |
| `player.transport` | Slot transport / play-pause (`pausedGlobal`, `userPaused`, `bwPaused`) | implicit |
| `queue.advance` | Queue advance / autoplay offer | implicit |
| `youtube.embed` | YouTube embed retry → page player | **explicit** |
| `sleep.timer` | Minute / at-end / idle / fade sleep timers | implicit |
| `health.watchdog` | Slot health watchdog | implicit |
| `youtube.clock` | YouTube playback clock (`PB.yt` vs slot fields) | implicit |
| `transcription.job` | Transcription job lifecycle | **explicit** |
| `download.job` | Offline download job | implicit |
| `torrent.automation` | Torrent finish/pause automation | implicit |
| `notification.lifecycle` | Notification popup lifecycle | implicit |
| `vod.browser` | VOD browser | implicit |
| `chapters.inline` | Inline chapter panel | implicit |
| `chapters.window` | Chapter pop-out bridge | implicit |
| `vod.history` | VOD back/forward history | implicit |
| `settings.save` | Settings save / commit / review | implicit |
| `multiview` | Latency / shield / groups / audio-focus | implicit |

### Medium

`resume.point`, `ad.mute`, `native.session`, `quality.ladder`, `seek.gesture`,
`torrent.search`, `torrent.stream`, `engine.install`, `ai.protocol`,
`transcription.ui`, `live.chat`, `history.ai`, `panels.detached`,
`website.slot`, `menu.exclusive`, `watch.room`, `settings.shell`,
`tooltip.preview`.

### Low

`continuity.grid`, `connectivity.net`, `player.version`, `player.chrome`,
`player.cursor`, `ai.usage`, `chat.worker`, `shared.work`, `async.writes`,
`session.snapshot`, `torrent.health`, `torrent.client`, `helper.install`,
`ai.usage.ui`, `allowance.panel`, `download.continuity`, `pin.mini`,
`onboarding`, `workspace.switch`, `palette.mirror`.

## Migration recipe

1. Pick a machine and list every write of its state. If a write is in another
   module, it is either a transition event or a bug.
2. Add a pure definition to `state-machine-catalog.js`: `initial`, `states`,
   `final`, guards and `after` timers. Do not put DOM or IPC in the definition.
3. Replace the writes with `machine.send('EVENT', payload)` (or a service
   `transition()` helper). Keep the public state string/object unchanged.
4. Make timers live on the state (`after`). Do not keep a parallel `setTimeout`
   handle that a transition can orphan.
5. Add a **status attribute** mirror for CSS/assistive tech:
   `DeckStateMachines.mirror(machine, el, { busy: ['queued','preparing'] })`.
6. Destroy dynamic machines on close/remove; derive ids from the owner
   (`slot`, `job`, `window`).
7. Add a unit test for the legal path, the illegal path and terminality.
8. Flip `status` to `explicit` only after no direct writes remain.

## Rules for new code

- One state field. Do not add a second `isDoingX` boolean beside it.
- A reader must not mutate state. `can()` is the read-only query.
- A terminal state must reject work produced by an older generation. Keep the
  generation token in context or compare the owner object.
- Timers must be cleared by leaving the state, not by a comment.
- Cancellation should abort the work, not only set a flag.
- UI derives from `machine.state`; it does not infer state from a timer handle.
- When a machine cannot be migrated yet, leave it in the inventory so the next
  agent does not have to rediscover it.

## Verification

```powershell
npm run check:state-machines
npm run build:renderer
npm run check:renderer
npm run audit:state-machines       # Electron smoke: inspector + watchdog dismiss
node test/qa/qa-notification-queue-core.js
```

Evidence from this pass: `test/output/state-machines/verification.json` (4/4 UI
checks), `inspector.png`, `watchdog-before-dismiss.png`,
`watchdog-after-dismiss.png`; `test/output/youtube-retry-state-machine/`
(9/9 real-playback retry checks) and
`test/output/youtube-page-fallback-state-machine/` (4/4 page-fallback checks);
earlier smoke captures are in `test/output/state-machine-smoke/`.

Packaged in both ARM64 editions on 2026-11-09: staged and final each passed 14
checks (state-machine UI 4, Settings 10); `test/output/state-machines-release/`
contains `results.json`, `promotion.json` (146 files hash-verified),
`package-markers.json` (18 markers per edition) and final screenshots. The final
ASAR matches source. Live-YouTube playback was not re-run against the packaged
EXEs; source playback passed before packaging and the ASAR is parity-identical.

## Known limits

- Real YouTube playback passed both suites in this pass (9/9 retry and 4/4
  page fallback). Repeated runs can still hit Google rate limits; do not treat
  a throttled run as a code failure.
- The inventory is a snapshot. New features can add implicit state; add a row
  or an explicit machine in the same change.
- `renderer/shared/state-machine.js` is also required by the main process. It
  resolves the host through `globalThis`, never a browser-only global, so a new
  timer or event hook must do the same.
- The inspector shows main-process machines only while the transcription
  service is reachable; it is intentionally silent when the IPC call fails.
