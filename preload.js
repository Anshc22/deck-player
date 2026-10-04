const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  toggleAlwaysOnTop: () => ipcRenderer.invoke('toggle-always-on-top'),
  getAlwaysOnTop: () => ipcRenderer.invoke('get-always-on-top'),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  fsFrame: (slot) => ipcRenderer.invoke('fs-frame', slot),
  onFrameCtx: (cb) => ipcRenderer.on('deck-frame-ctx', (_e, d) => { try { cb(d); } catch (_) {} }),
  quitAndInstall: () => ipcRenderer.invoke('quit-and-install'),
  onUpdateStatus: (cb) => {
    ipcRenderer.on('update-status', (_e, s) => cb(s));
  },
  notifyLive: (payload) => ipcRenderer.invoke('notify-live', payload),
  setTrayTip: (text) => ipcRenderer.invoke('set-tray-tip', text),
  saveBackup: (dump) => ipcRenderer.invoke('save-backup', dump),
  onOpenLiveUrl: (cb) => {
    ipcRenderer.on('open-live-url', (_e, d) => cb(d));
  },
  onOpenInSlot: (cb) => {
    ipcRenderer.on('open-in-slot', (_e, d) => cb(d));
  },
  onChildWindow: (cb) => {
    ipcRenderer.on('deck-child-window', (_e, d) => cb(d));
  },
  onBgState: (cb) => {
    ipcRenderer.on('deck-bg-state', (_e, d) => cb(d));
  },
  toggleMiniPlayer: () => ipcRenderer.invoke('toggle-mini-player'),
  getMiniState: () => ipcRenderer.invoke('get-mini-state'),
  onToggleMiniFromTray: (cb) => {
    ipcRenderer.on('toggle-mini-from-tray', () => cb());
  },
  fetchJson: (url, extraHeaders) => ipcRenderer.invoke('fetch-json', url, extraHeaders || null),
  twitchGql: (payload) => ipcRenderer.invoke('twitch-gql', payload || null),
  twitchSend: (channel, message) => ipcRenderer.invoke('twitch-send', channel, message),
  youtubeSend: (videoId, message) => ipcRenderer.invoke('youtube-send', videoId, message),
  ytChannelLive: (target) => ipcRenderer.invoke('yt-channel-live', target),
  ytVideoLive: (videoId) => ipcRenderer.invoke('yt-video-live', videoId),
  ytChannelVideos: (target) => ipcRenderer.invoke('yt-channel-videos', target),
  ytShorts: (ids) => ipcRenderer.invoke('yt-shorts', ids),
  ytChannelTab: (opts) => ipcRenderer.invoke('yt-channel-tab', opts),
  ytChannelSearch: (q) => ipcRenderer.invoke('yt-channel-search', q),
  webFollow: (opts) => ipcRenderer.invoke('web-follow', opts),
  webLogin: (platform) => ipcRenderer.invoke('web-login', platform),
  setChatTheme: (colors) => ipcRenderer.invoke('deck-chat-theme', colors),
  ytLiveChat: (p) => ipcRenderer.invoke('yt-live-chat', p),
  twitchPublic: (p) => ipcRenderer.invoke('twitch-public', p),
  ytComments: (p) => ipcRenderer.invoke('yt-comments', p),
  ytTranscript: (p) => ipcRenderer.invoke('yt-transcript', p || null),
  listRecordings: () => ipcRenderer.invoke('list-recordings'),
  opencodeAuth: () => ipcRenderer.invoke('opencode-auth'),
  aiFetch: (p) => ipcRenderer.invoke('ai-fetch', p || null),
  adProbe: (p) => ipcRenderer.invoke('ad-probe', p || null),
  setFrameRate: (p) => ipcRenderer.invoke('deck-frame-rate', p),
  paintProbe: (p) => ipcRenderer.invoke('deck-paint-probe', p),
  getFrameRate: (p) => ipcRenderer.invoke('deck-frame-rate-get', p),
  ytHls: (p) => ipcRenderer.invoke('yt-hls', p || null),
  // Direct streams, folders / network shares, DLNA, feeds
  streamHeaders: (p) => ipcRenderer.invoke('stream-headers-set', p || null),
  streamHeadersTest: (url) => ipcRenderer.invoke('stream-headers-test', url),
  mediaRegister: (p) => ipcRenderer.invoke('media-register', p),
  folderPick: () => ipcRenderer.invoke('folder-pick'),
  folderScan: (p) => ipcRenderer.invoke('folder-scan', p || null),
  dlnaDiscover: () => ipcRenderer.invoke('dlna-discover'),
  dlnaBrowse: (p) => ipcRenderer.invoke('dlna-browse', p || null),
  feedFetch: (url) => ipcRenderer.invoke('feed-fetch', url),
  // Countdown cards
  linkCheck: (url) => ipcRenderer.invoke('link-check', url),
  trayLive: (p) => ipcRenderer.invoke('tray-live', p || null),
  showWindow: () => ipcRenderer.invoke('show-window'),
  recPower: (on) => ipcRenderer.invoke('rec-power', !!on),
  onShowLiveList: (cb) => { ipcRenderer.on('show-live-list', (_e, d) => cb(d)); },
  onNotifAction: (cb) => { ipcRenderer.on('notif-action', (_e, d) => cb(d)); },
  onOpenPlaylistFile: (cb) => { ipcRenderer.on('open-playlist-file', (_e, d) => cb(d)); },
  mediaProbe: (t) => ipcRenderer.invoke('media-probe', t),
  playableStart: (p) => ipcRenderer.invoke('playable-start', p),
  playableCache: (op) => ipcRenderer.invoke('playable-cache', op),
  onPlayableProgress: (cb) => { ipcRenderer.on('playable-progress', (_e, d) => { try { cb(d); } catch (_) {} }); },
  subsEmbeddedAll: (t) => ipcRenderer.invoke('subs-embedded-all', t),
  mediaSiblings: (t) => ipcRenderer.invoke('media-siblings', t),
  memSnapshot: () => ipcRenderer.invoke('mem-snapshot'),
  memClose: (p) => ipcRenderer.invoke('mem-close', p),
  memPrefs: (set) => ipcRenderer.invoke('mem-prefs', set),
  memRestart: () => ipcRenderer.invoke('mem-restart'),
  memSelf: () => { try { return process.getProcessMemoryInfo(); } catch (_) { return Promise.resolve(null); } },
  onOpenLocalFiles: (cb) => { ipcRenderer.on('open-local-files', (_e, d) => { try { cb(d); } catch (_) {} }); },
  containerCookies: (p) => ipcRenderer.invoke('container-cookies', p || null),
  containerLogin: (p) => ipcRenderer.invoke('container-login', p || null),
  dlStart: (p) => ipcRenderer.invoke('dl-start', p || null),
  dlProgress: () => ipcRenderer.invoke('dl-progress'),
  dlCancel: (id) => ipcRenderer.invoke('dl-cancel', id),
  dlList: () => ipcRenderer.invoke('dl-list'),
  dlDelete: (id) => ipcRenderer.invoke('dl-delete', id),
  dlKeep: (id, keep) => ipcRenderer.invoke('dl-keep', id, keep),
  dlInfo: () => ipcRenderer.invoke('dl-info'),
  dlReveal: (id) => ipcRenderer.invoke('dl-reveal', id || null),
  gpuInfo: () => ipcRenderer.invoke('gpu-info'),
  appVersion: () => ipcRenderer.invoke('app-version'),
  netId: () => ipcRenderer.invoke('net-id'),
  onOsLock: (cb) => { ipcRenderer.on('deck-os-lock', (_e, d) => cb(d)); },
  subsSiblings: (file, altPath) => ipcRenderer.invoke('subs-siblings', file, altPath || null),
  subsPick: () => ipcRenderer.invoke('subs-pick'),
  subsRead: (file) => ipcRenderer.invoke('subs-read', file),
  subsEmbedded: (file, altPath, streamIndex) => ipcRenderer.invoke('subs-embedded', file, altPath || null, streamIndex == null ? null : streamIndex),
  subsEmbeddedList: (file, altPath) => ipcRenderer.invoke('subs-embedded-list', file, altPath || null),
  subsOsDownload: (p) => ipcRenderer.invoke('subs-os-download', p || null),
  // Real path of a File from <input type=file> / drag-and-drop ('' when it
  // has none), so local files can be reopened after a restart.
  pathForFile: (f) => { try { return (webUtils && webUtils.getPathForFile(f)) || ''; } catch (_) { return ''; } },
  mediaPick: () => ipcRenderer.invoke('media-pick'),
  localThumb: (target) => ipcRenderer.invoke('local-thumb', target),
  localReveal: (target) => ipcRenderer.invoke('local-reveal', target),
  localOpen: (target) => ipcRenderer.invoke('local-open', target),
  localExists: (target) => ipcRenderer.invoke('local-exists', target),
  gsYtSearch: (p) => ipcRenderer.invoke('gs-yt-search', p || null),
  twBrowse: (p) => ipcRenderer.invoke('tw-browse', p || null),
  twClips: (p) => ipcRenderer.invoke('tw-clips', p || null),
  chanPreview: (p) => ipcRenderer.invoke('chan-preview', p || null),
  chatLogAppend: (lines) => ipcRenderer.invoke('chatlog-append', lines),
  chatLogDays: () => ipcRenderer.invoke('chatlog-days'),
  chatLogRead: (p) => ipcRenderer.invoke('chatlog-read', p || null),
  chatLogSearch: (p) => ipcRenderer.invoke('chatlog-search', p || null),
  chatLogDelete: (day) => ipcRenderer.invoke('chatlog-delete', day),
  chatLogReveal: (day) => ipcRenderer.invoke('chatlog-reveal', day || null),
  chatLogPrune: (keep) => ipcRenderer.invoke('chatlog-prune', keep),
  ytUpcomingVideo: (id) => ipcRenderer.invoke('yt-upcoming-video', id),
  ytUpcomingChannel: (t) => ipcRenderer.invoke('yt-upcoming-channel', t),
  twitchEventInfo: (login) => ipcRenderer.invoke('twitch-event-info', login),
  // Window memory / always-on-top / displays
  placesInfo: () => ipcRenderer.invoke('places-info'),
  placesSet: (p) => ipcRenderer.invoke('places-set', p || null),
  placesForget: (key) => ipcRenderer.invoke('places-forget', key || null),
  windowTop: (key, on) => ipcRenderer.invoke('window-top', key, on),
  windowToDisplay: (key, index) => ipcRenderer.invoke('window-to-display', key, index),
  windowFocus: (key) => ipcRenderer.invoke('window-focus', key),
  windowClose: (key) => ipcRenderer.invoke('window-close', key),
  windowReopen: (key) => ipcRenderer.invoke('window-reopen', key),
  setAdMute: (on) => ipcRenderer.invoke('deck-ad-mute', on),
  adStatus: () => ipcRenderer.invoke('deck-ad-status'),
  adPoll: () => ipcRenderer.invoke('deck-ad-poll'),
  setSlotMute: (p) => ipcRenderer.invoke('deck-slot-mute', p || null),
  chatPopout: (p) => ipcRenderer.invoke('chat-popout', p),
  chatPopoutList: () => ipcRenderer.invoke('chat-popout-list'),
  chatPopoutTop: (key, on) => ipcRenderer.invoke('chat-popout-top', key, on),
  chatPopoutClose: (key) => ipcRenderer.invoke('chat-popout-close', key),
  // Fired when an allowed sign-in popup closes: cookies live in the same
  // session, so the renderer just reloads its chat panes.
  onSignInDone: (cb) => {
    ipcRenderer.on('deck-signin-done', () => cb());
  },
  ytChannelAvatar: (target) => ipcRenderer.invoke('yt-channel-avatar', target),
  saveRecording: (payload) => ipcRenderer.invoke('save-recording', payload),
  captureSlot: (rect) => ipcRenderer.invoke('capture-slot', rect || null),
  revealRecording: (file) => ipcRenderer.invoke('reveal-recording', file),
  chooseMediaDir: () => ipcRenderer.invoke('choose-media-dir'),
  ytVodChat: (videoId) => ipcRenderer.invoke('yt-vod-chat', videoId),
  ytVodChatPage: (payload) => ipcRenderer.invoke('yt-vod-chat-page', payload || null),
  ytReplayAt: (payload) => ipcRenderer.invoke('yt-replay-at', payload || null),
  listCaptureSources: () => ipcRenderer.invoke('list-capture-sources'),
  fetchText: (url) => ipcRenderer.invoke('fetch-text', url),
  fetchImageData: (url) => ipcRenderer.invoke('fetch-image-data', url),
  twitchUser: (login) => ipcRenderer.invoke('twitch-user', login),
  openChatWindow: (payload) => ipcRenderer.invoke('open-chat-window', payload),
  closeChatWindow: () => ipcRenderer.invoke('close-chat-window'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (partial) => ipcRenderer.invoke('set-settings', partial),
  onSettingsChanged: (cb) => {
    ipcRenderer.on('settings-changed', (_e, s) => cb(s));
  },
  setProgress: (value) => ipcRenderer.invoke('set-progress', value),
  setOverlayIcon: (dataUrl, description) => ipcRenderer.invoke('set-overlay-icon', dataUrl, description),
  openSpotifyLogin: () => ipcRenderer.invoke('open-spotify-login'),
  openPipSlot: (payload) => ipcRenderer.invoke('open-pip-slot', payload),
  recordHint: () => ipcRenderer.invoke('record-hint'),
  spotifyLogout: () => ipcRenderer.invoke('spotify-logout'),
  onSpotifyLoginClosed: (cb) => { ipcRenderer.on('spotify-login-closed', () => cb()); },
  startTwitchOAuth: () => ipcRenderer.invoke('oauth-twitch-start'),
  pollTwitchOAuth: () => ipcRenderer.invoke('oauth-twitch-poll'),
  startYouTubeOAuth: () => ipcRenderer.invoke('oauth-youtube-start'),
  startSpotifyOAuth: () => ipcRenderer.invoke('oauth-spotify-start'),
  disconnectSpotify: () => ipcRenderer.invoke('oauth-spotify-disconnect'),
  spotifyApi: (method, apiPath, payload) => ipcRenderer.invoke('spotify-api', method, apiPath, payload === undefined ? null : payload),
  disconnectTwitch: () => ipcRenderer.invoke('oauth-twitch-disconnect'),
  disconnectYouTube: () => ipcRenderer.invoke('oauth-youtube-disconnect'),
  importTwitchFollows: () => ipcRenderer.invoke('import-twitch-follows'),
  importYouTubeSubs: () => ipcRenderer.invoke('import-youtube-subs'),
  getOAuthStatus: () => ipcRenderer.invoke('oauth-status'),
  getOAuthRedirectUrls: () => ipcRenderer.invoke('oauth-redirect-urls'),
  onOAuthUpdate: (cb) => {
    ipcRenderer.on('oauth-update', (_e, data) => cb(data));
  },

  // ——— Feature pack v25 ———
  // Multi-PiP (one window per slot key, plus a "follow active slot" window)
  closePipSlot: (index) => ipcRenderer.invoke('close-pip-slot', index),
  closePipAll: () => ipcRenderer.invoke('close-pip-all'),
  listPip: () => ipcRenderer.invoke('list-pip'),
  // Window geometry: remember per preset + snap halves/quarters
  getWindowBounds: () => ipcRenderer.invoke('get-window-bounds'),
  setWindowBounds: (bounds) => ipcRenderer.invoke('set-window-bounds', bounds),
  snapWindow: (mode) => ipcRenderer.invoke('snap-window', mode),
  // Global hotkeys (fire while Deck is unfocused)
  setGlobalHotkeys: (list) => ipcRenderer.invoke('set-global-hotkeys', list),
  scCombos: (list) => ipcRenderer.send('sc-combos', list),
  scRecording: (on) => ipcRenderer.send('sc-recording', !!on),
  getGlobalHotkeys: () => ipcRenderer.invoke('get-global-hotkeys'),
  setEmbedFocus: (on) => ipcRenderer.send('embed-focus', !!on),
  onEmbedKey: (cb) => {
    ipcRenderer.on('embed-key', (_e, k) => cb(k));
  },
  onEmbedShift: (cb) => {
    ipcRenderer.on('embed-shift', (_e, down) => cb(!!down));
  },
  onGlobalHotkey: (cb) => {
    ipcRenderer.on('global-hotkey', (_e, h) => cb(h));
  },
  // Second window: video wall / control deck
  openDeckWindow: (payload) => ipcRenderer.invoke('open-deck-window', payload),
  closeDeckWindow: () => ipcRenderer.invoke('close-deck-window'),
  getDeckWindow: () => ipcRenderer.invoke('get-deck-window'),
  onDeckWindowClosed: (cb) => {
    ipcRenderer.on('deck-window-closed', () => cb());
  },
  sendDeckState: (state) => ipcRenderer.send('deck-state', state),
  onWallState: (cb) => {
    ipcRenderer.on('deck-wall-state', (_e, s) => cb(s));
  },
  sendRemoteCmd: (cmd) => ipcRenderer.send('remote-cmd', cmd),
  onRemoteCmd: (cb) => {
    ipcRenderer.on('deck-remote-cmd', (_e, c) => cb(c));
  },
  // Detachable panel windows (VOD browser, related, history, playlists,
  // queue, library): native windows for any display, fully operable.
  openPanelWindow: (payload) => ipcRenderer.invoke('open-panel-window', payload || null),
  closePanelWindow: (panel) => ipcRenderer.invoke('close-panel-window', panel || null),
  listPanelWindows: () => ipcRenderer.invoke('list-panel-windows'),
  setPanelOnTop: (panel, on) => ipcRenderer.invoke('panel-window-top', panel, on),
  moveWindowDisplay: (target) => ipcRenderer.invoke('move-window-display', target),
  // Health watchdog: check that an embed URL actually resolves (404s/blocks)
  probeUrl: (url) => ipcRenderer.invoke('probe-url', url),
  // Kick VOD page-uuid -> HLS via hidden-window resolve (no public API exists)
  resolveKickVod: (url) => ipcRenderer.invoke('resolve-kick-vod', url),
  // Chat links: open in system browser + hover page preview
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  linkPreview: (url) => ipcRenderer.invoke('link-preview', url),
  // In-app log viewer
  sendLog: (payload) => ipcRenderer.invoke('renderer-log', payload || null),
  getLogs: () => ipcRenderer.invoke('get-logs'),
  clearLogs: () => ipcRenderer.invoke('clear-logs'),
  // Follow / subscribe both ways + channel extras
  twitchFollow: (login) => ipcRenderer.invoke('twitch-follow', login),
  twitchUnfollow: (login) => ipcRenderer.invoke('twitch-unfollow', login),
  twitchChannelEvents: (login) => ipcRenderer.invoke('twitch-channel-events', login),
  youtubeSubStatus: (channelId) => ipcRenderer.invoke('youtube-sub-status', channelId),
  youtubeSubscribe: (channelId) => ipcRenderer.invoke('youtube-subscribe', channelId),
  youtubeUnsubscribe: (subId) => ipcRenderer.invoke('youtube-unsubscribe', subId),
  youtubeRate: (payload) => ipcRenderer.invoke('youtube-rate', payload || null),
  ytVideoDetails: (videoId) => ipcRenderer.invoke('yt-video-details', videoId)
});
