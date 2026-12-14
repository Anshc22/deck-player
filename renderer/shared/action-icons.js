(function(root) {
  'use strict';
  const paths = {
    code:'M8 5l-6 7 6 7M16 5l6 7-6 7M14 3l-4 18',
    home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
    crop:'M6 3v15h15M3 6h15v15',
    zoomIn:'M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14M15 15l6 6M7 10h6M10 7v6',
    zoomOut:'M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14M15 15l6 6M7 10h6',
    twitter: 'M4 4h4l12 16h-4zM20 4l-7 8M4 20l7-8',
    windowMin: 'M5 12h14',
    windowMax: 'M5 5h14v14H5z',
    windowRestore: 'M8 5h11v11M5 8h11v11H5z',
    play: 'M7 4.5v15l12-7.5z',
    list: 'M4 6h16M4 12h16M4 18h16',
    queue: 'M3 6h13M3 12h13M3 18h8M18 15v6M15 18h6',
    playlist: 'M3 6h12M3 12h12M3 18h7M17 18.5a2 2 0 1 1-1-1.7V9l5-1.5',
    film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
    filter: 'M4 5h16l-6.5 8v6l-3 2v-8z',
    search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4',
    star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
    clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2',
    follow: 'M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM19 8v6M16 11h6',
    unfollow: 'M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM16 11h6',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    record: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    scissors: 'M6 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6 15.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 8l12 10M8 16L20 6',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
    calendar: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4',
    sparkles: 'M12 3l1.8 4.6L18 9.5l-4.2 1.9L12 16l-1.8-4.6L6 9.5l4.2-1.9zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
    chat: 'M4 5h16v11H9l-5 4z',
    window: 'M3 5h18v14H3zM3 9h18',
    live: 'M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM8 8a5.5 5.5 0 0 0 0 8M16 8a5.5 5.5 0 0 1 0 8M5 5a9.5 9.5 0 0 0 0 14M19 5a9.5 9.5 0 0 1 0 14',
    zap: 'M13 2L4 14h7l-1 8 9-12h-7z',
    pip: 'M3 5h18v14H3zM12 12h7v5h-7z',
    maximize: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    music: 'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM9 18V5l11-2v13M20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
    login: 'M14 4h5v16h-5M10 8l4 4-4 4M14 12H3',
    logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
    minimize: 'M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6',
    monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
    undo: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5',
    check: 'M5 12.5l4.2 4.2L19 7',
    sync: 'M4 10a8 8 0 0 1 14-4l2 2M20 14a8 8 0 0 1-14 4l-2-2M20 4v4h-4M4 20v-4h4',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    brush: 'M18 3l3 3-9 9-3-3zM9 12l3 3-2 2a3 3 0 0 1-4 0l-.5-.5a3 3 0 0 0-2.5-1c2-1.5 3-2.5 4-4.5z',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    keyboard: 'M3 6h18v12H3zM7 10h1M11 10h1M15 10h1M7 14h10',
    save: 'M5 3h12l3 3v15H5zM8 3v5h8M8 21v-7h8v7',
    download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
    upload: 'M12 21V9M7 14l5-5 5 5M4 3h16',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
    plus: 'M12 5v14M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    share: 'M18 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
    shuffle: 'M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3',
    layout: 'M3 4h18v16H3zM12 4v16M3 12h9',
    mixer: 'M6 3v18M12 3v18M18 3v18M4 8h4M10 15h4M16 10h4',
    focus: 'M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    pin: 'M12 17v5M8 3h8l-1 5 3 4H6l3-4z',
    chevDown: 'M6 9l6 6 6-6',
    chevRight: 'M9 6l6 6-6 6',
    ban: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM5.6 5.6l12.8 12.8',
    smile: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.2v.8M15 9.2v.8',
    globe: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3z',
    more: 'M4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M10.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M16.8 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0',
    volume: 'M4 9h4l5-4v14l-5-4H4zM17 8a5 5 0 0 1 0 8',
    volumeMute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
    info: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5h.01',
    text: 'M4 6h16M4 12h10M4 18h14',
    wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
    headphones: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H4zM17 14h3v6h-3z',
    captions: 'M3 5.5h18v13H3zM10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6',
    x: 'M6 6l12 12M18 6L6 18',
    thumb: 'M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 3 2l-1 5h5.5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.2 20H7',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
    touch: 'M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v2M17 11a2 2 0 0 1 4 0v4a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L5 15a2 2 0 0 1 3.3-2.3L9 14',
    database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
  };
  Object.assign(paths, {
    folder: 'M3 6h7l2 2h9v12H3zM3 6V4h7l2 2',
    pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
    stop: 'M5 5h14v14H5z',
    back: 'M14 5l-7 7 7 7M7 12h14',
    forward: 'M10 5l7 7-7 7M3 12h14',
    redo: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
    sort: 'M4 6h16M4 12h11M4 18h6M19 11v9M16 17l3 3 3-3',
    user: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21v-2a8 8 0 0 1 16 0v2',
    help: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2.2M12 17h.01',
    speed: 'M4 19a9 9 0 1 1 16 0M12 14l5-6M7 17h10',
    image: 'M3 4h18v16H3zM3 16l6-6 5 5 3-3 4 4M16 7h.01',
    archive: 'M3 4h18v4H3zM5 8v12h14V8M9 12h6',
    skipBack: 'M5 5v14M19 5L8 12l11 7z',
    skipForward: 'M19 5v14M5 5l11 7-11 7z',
    playPause: 'M4 5v14l10-7zM17 5v14M21 5v14',
    gift: 'M3 8h18v5H3zM5 13v8h14v-8M12 8v13M12 8H8a3 3 0 1 1 3-3l1 3h4a3 3 0 1 0-3-3z',
    heart: 'M12 20L4.5 12.5a5 5 0 0 1 7.5-6.6 5 5 0 0 1 7.5 6.6z'
  });
  const rules = [
    [/^(?:edit )?categor(?:y|ies)\b/i, 'folder'],
    [/^(?:open|choose|pick|select) (?:a |an |the )?(?:file|folder|directory)\b|^file$|^folder$/i, 'folder'],
    [/^(?:workspaces?|dock|snap|center)\b/i, 'window'],
    [/^(?:sync)\b/i, 'sync'],
    [/^(?:scrubber|playback tools)\b/i, 'play'],
    [/^(?:choose sources|set up more sources|source$)\b/i, 'wifi'],
    [/^(?:disable visible)\b/i, 'ban'],
    [/^(?:success)$/i, 'check'],
    [/^(?:avg time|last ok)$/i, 'clock'],
    [/^(?:chat)\b/i, 'chat'],
    [/^(?:slot \d+)$/i, 'grid'],
    [/^(?:tabs|stack|grid|merged)$/i, 'layout'],
    [/^(?:theme|appearance|color)\b/i, 'brush'],
    [/^(?:set key|hotkey|shortcut)\b/i, 'keyboard'],
    [/^(?:muted?|unmute)\b/i, 'volume'],
    [/^(?:obs|start (?:logging|recording))\b/i, 'record'],
    [/^(?:time (?:\/|wall)|sleep)\b/i, 'clock'],
    [/^(?:network wall|connections?)\b/i, 'wifi'],
    [/^(?:run|generate|summarize|ask ai|analyze|detect)\b/i, 'sparkles'],
    [/^(?:transcribe|chapters|clean punctuation)\b/i, 'text'],
    [/^(?:translate|language)\b/i, 'globe'],
    [/^(?:rules?|quarantine|quarantined)\b/i, 'shield'],
    [/^(?:ad history|changelog)\b/i, 'history'],
    [/^(?:display)\b/i, 'monitor'],
    [/^(?:top)\b/i, 'pin'],
    [/^(?:label it)\b/i, 'edit'],
    [/^(?:load more)\b/i, 'plus'],
    [/^(?:use|remember)\b/i, 'check'],
    [/^(?:go)\b/i, 'forward'],
    [/^(?:clean)\b/i, 'trash'],
    [/^[AB]\s*·\s*(?:reference|speech|music|night)\b/i, 'headphones'],
    [/^(?:cancel|close|dismiss|quit|exit|disconnect|sign out|log out)\b/i, 'x'],
    [/^(?:done|apply|confirm|accept|allow|select|check all|mark|enable)\b/i, 'check'],
    [/^(?:save|export|backup|back up)\b/i, 'save'],
    [/^(?:import|upload|restore from)\b/i, 'upload'],
    [/^(?:delete|remove|clear|forget|prune|uninstall)\b/i, 'trash'],
    [/^(?:unfollow|unsubscribe)\b/i, 'unfollow'],
    [/^(?:follow|subscribe)\b/i, 'follow'],
    [/^(?:queue|enqueue|add to (?:the )?(?:media )?queue)\b/i, 'queue'],
    [/^(?:play|resume|watch|listen|preview|start)\b/i, 'play'],
    [/^(?:pause)\b/i, 'pause'],
    [/^(?:stop|abort)\b/i, 'stop'],
    [/^(?:refresh|reload|retry|reconnect|restart|reset|rescan|update|check for updates)\b/i, 'refresh'],
    [/^(?:search|find|scan|lookup|inspect|identify|resolve|browse)\b/i, 'search'],
    [/^(?:copy|duplicate|clone)\b/i, 'copy'],
    [/^(?:paste)\b/i, 'copy'],
    [/^(?:add|new|create|insert|include)\b/i, 'plus'],
    [/^(?:edit|rename|change name)\b/i, 'edit'],
    [/^(?:download|fetch|install)\b/i, 'download'],
    [/^(?:open|choose|pick|select) (?:a |an |the )?(?:file|folder|directory)\b|^file$|^folder$/i, 'folder'],
    [/^(?:open|launch|detach|pop out)\b/i, 'window'],
    [/^(?:connect|sign in|log in|authorize)\b/i, 'login'],
    [/^(?:accounts?|profiles?|identity)\b/i, 'user'],
    [/^(?:settings?|configure|setup|preferences?|options?|defaults?)\b/i, 'gear'],
    [/^(?:next|forward)\b/i, 'forward'],
    [/^(?:back|previous)\b/i, 'back'],
    [/^(?:undo|restore)\b/i, 'undo'],
    [/^(?:redo)\b/i, 'redo'],
    [/^(?:pin|unpin|favorite|unfavorite)\b/i, 'pin'],
    [/^(?:share|publish)\b/i, 'share'],
    [/^(?:sort|order)\b/i, 'sort'],
    [/^(?:filter)\b/i, 'filter'],
    [/^(?:shuffle|random)\b/i, 'shuffle'],
    [/^(?:show|hide|reveal|view|expand|collapse)\b/i, 'eye'],
    [/^(?:help|about|details|info|diagnostics|report|logs?)\b/i, 'info'],
    [/^(?:test|check|validate|verify)\b/i, 'check']
  ];
  const sections = [
    [/^(?:dgg bigscreen|live grid|layout|grid|stack|merged|tabs)\b/i, 'grid'],
    [/^(?:media )?(?:queue|playlists?|library)\b/i, 'playlist'],
    [/^(?:history|continue watching|recent)\b/i, 'history'],
    [/^(?:favorites?|watch later|markers?|bookmarks?)\b/i, 'star'],
    [/^(?:audio|mixer|volume|output|loudness|equalizer)\b/i, 'mixer'],
    [/^(?:video|picture|appearance|theme|color|display)\b/i, 'brush'],
    [/^(?:playback|speed|seek|scrub|replay)\b/i, 'play'],
    [/^(?:chat|messages?|mentions?|emotes?)\b/i, 'chat'],
    [/^(?:captions?|subtitles?|transcripts?)\b/i, 'captions'],
    [/^(?:chapters?|notes?|text)\b/i, 'text'],
    [/^(?:streams?|live|broadcast)\b/i, 'live'],
    [/^(?:calendar|schedule|events?|date|time)\b/i, 'calendar'],
    [/^(?:search|discovery|browse)\b/i, 'search'],
    [/^(?:downloads?|torrents?)\b/i, 'download'],
    [/^(?:sources?)\b/i, 'globe'],
    [/^(?:network|connections?)\b/i, 'wifi'],
    [/^(?:storage|files?|folders?|backups?)\b/i, 'folder'],
    [/^(?:workspace|windows?|panels?|desktop)\b/i, 'window'],
    [/^(?:accounts?|profiles?)\b/i, 'user'],
    [/^(?:keyboard|shortcuts?|hotkeys)\b/i, 'keyboard'],
    [/^(?:notifications?|alerts?)\b/i, 'bell'],
    [/^(?:security|privacy|private|containers?)\b/i, 'shield'],
    [/^(?:ai|smart|automation|workflow)\b/i, 'sparkles'],
    [/^(?:settings?|general|preferences?|advanced|tools?)\b/i, 'gear'],
    [/^(?:help|about|diagnostics|health|statistics|performance)\b/i, 'chart']
  ];
  function infer(label, heading = false) {
    const text = String(label || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
    if (!text || !/[a-z]/i.test(text)) return '';
    return ((heading ? sections : rules).find(([pattern]) => pattern.test(text)) || [])[1] || '';
  }
  function svg(name, cls = '') {
    if (typeof paths[name] !== 'string') return '';
    return '<svg class="dk-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + paths[name] + '"/></svg>';
  }
  // Convert coloured brand artwork to a silhouette with real cut-outs.
  // The coloured outer rect inherits the active document's icon colour.
  function monochrome(markup,id){
    if(typeof markup!=='string'||!/^[-\w]+$/.test(id))return '';
    const primary=markup.match(/\bfill="(?!none)([^"]+)"/i)?.[1]?.toLowerCase();
    const shape=markup.replace(/\b(fill|stroke)="([^"]+)"/gi,(all,key,value)=>/^(none|transparent)$/i.test(value)?all:key+'="'+(value.toLowerCase()===primary?'#fff':'#000')+'"');
    return '<defs><mask id="'+id+'" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24" mask-type="luminance">'+shape+'</mask></defs><rect width="24" height="24" fill="currentColor" mask="url(#'+id+')"/>';
  }
  const GLYPHS=[['🔇','volumeMute'],['🔊','volume'],['🔉','volume'],['🔈','volume'],['🎧','headphones'],['🔔','bell'],['🎤','mic'],['📌','pin'],['⚙','gear'],['⛶','maximize'],['↻','refresh'],['⟳','refresh'],['⟲','refresh'],['▶','play'],['►','play'],['⏵','play'],['⏸','pause'],['❚❚','pause'],['⏹','stop'],['■','stop'],['⇄','shuffle'],['⇆','shuffle'],['⇔','shuffle'],['⧉','copy'],['▣','monitor'],['★','star'],['☆','star'],['✓','check'],['✔','check'],['×','x'],['✕','x'],['✖','x'],['＋','plus'],['+','plus'],['…','more'],['⋯','more'],['←','back'],['→','forward'],['‹','back'],['›','forward'],['▼','chevDown'],['▾','chevDown'],['?','help'],['\u{1f4c1}','folder'],['\u{1f4c2}','folder'],['\u{1f4be}','save'],['\u{1f5d1}','trash'],['\u{1f4cb}','copy'],['\u{1f517}','link'],['\u{1f50d}','search'],['\u{1f4f7}','camera'],['\u{1f3b5}','music'],['\u{1f4c5}','calendar'],['\u{1f4ca}','chart'],['\u{1f4e5}','download'],['\u2b07','download'],['\u2b06','upload'],['\u26a0','info']];
  GLYPHS.push(
    ['\u23ee','skipBack'],['\u23ed','skipForward'],['\u23e9','skipForward'],['\u23ea','skipBack'],['\u23ef','playPause'],
    ['\u{1f399}','mic'],['\u{1f381}','gift'],['\u23f1','clock'],['\u266a','music'],['\u{1f441}','eye'],
    ['\u2637','queue'],['\u2630','text'],['\u2197','window'],['\u2b50','star'],['\u2665','heart'],['\u2195','sort'],
    ['\u{1f600}','smile'],['\u23fa','record'],['\u{1f4ef}','bell'],['\u2705','check'],['\u274c','x'],
    ['\u2728','sparkles'],['\u270e','edit'],['\u26d4','ban'],['\u25c0','back'],['\u{1f3a8}','brush'],['\u21a9','undo'],
    ['\u{1f4e3}','bell'],['\u{1f4e1}','live'],['\u{1f5a7}','wifi'],['\u2194','shuffle'],['\u{1f422}','speed'],
    ['\u{1f465}','user'],['\u{1f916}','sparkles'],['\u{1f4ac}','chat'],['\u{1f4dd}','edit'],['\u229e','grid'],
    ['\u2922','maximize'],['\u25ad','minimize'],['\u{1f512}','shield'],['\u{1f153}','headphones']
  );
  const GLYPH_MAP=new Map(GLYPHS);
  const GLYPH_LABELS={volume:'Volume',volumeMute:'Muted',gear:'Settings',maximize:'Fullscreen',refresh:'Refresh',play:'Play',pause:'Pause',stop:'Stop',shuffle:'Swap',copy:'Copy',monitor:'Player',star:'Favorite',check:'Selected',x:'Close',plus:'Add',more:'More options',back:'Back',forward:'Forward',chevDown:'Expand',help:'Help',headphones:'Audio',bell:'Notifications',mic:'Microphone',pin:'Pin',skipBack:'Previous',skipForward:'Next',playPause:'Play or pause'};
  function glyphIcon(value){
    const text=String(value||'').trim();if(!text)return null;
    const plain=text.indexOf('\ufe0f')>=0?text.replace(/\ufe0f/g,''):text;
    const exact=GLYPH_MAP.get(plain);
    if(exact)return {mark:plain,icon:exact,only:true};
    const sp=plain.indexOf(' ');
    if(sp>0&&sp<=4){const mark=plain.slice(0,sp);if(mark!=='?'){const ic=GLYPH_MAP.get(mark);if(ic)return {mark,icon:ic,only:false};}}
    return null;
  }
  const compactScopes = '.header-actions,#loadForm,.dk-empty-acts,.q-head,.chat-header,.library-head,.reel-label,.du-library-actions,.deck-bulk-acts,.modal .actions,.ms-foot,.hs-stream-actions,.hs-stats-footer,.hs-tools-actions,.vb-actions,.vb-head,.vb-search,.vb-filters,.vb-res-acts,.vb-res-filters,.vb-batch,.sub-search,.sub-tools,.sub-actions,.lt-result-actions,.lt-job-actions,.lt-bulk,.di-item-actions,.di-nav,.di-origin,.di-selection,.di-bulk,.di-preview-actions,.set-actions,.toolbar,.panel-heading .actions,.selection-bar .actions,.dialog-actions,[role="toolbar"]';
  const compactExclusions = '[data-keep-action-label],[data-no-action-icon],[role="tab"],[role="menuitem"],[role="combobox"],[aria-haspopup="listbox"],.set-nav-item,.danger,.dk-home-card,.cp-row,.chip,.lg-head,.gm-category,[data-dl-state],[data-value],[data-theme],[data-preset],#ltStart,#connectionShortcut,#hdrReset,#settingsResetAll,#settingsCancel,#memDone,#addMagnet,#addFile';
  const compactMenus = '#moreMenu,.more-menu,.du-menu,.deck-ctx,.queue-tools-pop,.slot-popup,.pl-menu,[role="menu"],[role="alertdialog"]';
  function actionText(el){
    const walker=el.ownerDocument.createTreeWalker(el,4),parts=[];let node;
    while((node=walker.nextNode()))if(!node.parentElement.closest('svg,[aria-hidden="true"],.more-ovf-n,.hdr-count,.badge,.du-badge'))parts.push(node.textContent);
    return parts.join(' ').replace(/\s+/g,' ').trim();
  }
  function compactEligible(el){
    if(!el.matches('button')||el.matches(compactExclusions)||el.closest(compactMenus)||el.querySelector('input,select,textarea,img'))return false;
    if(!el.hasAttribute('data-compact-action')&&!el.closest(compactScopes))return false;
    const label=actionText(el);
    // Formats, numeric values and mode choices convey information the icon cannot.
    if(/\d|\b(?:csv|json|srt|vtt|txt|xml|pdf)\b|\b(?:on|off|auto|default|tabs|stack|merged|enabled|disabled)\s*$/i.test(label))return false;
    if(el.matches('.primary,.tp-primary')&&!/^(?:play|pause|resume|search|close)$/i.test(label))return false;
    if(el.hasAttribute('data-compact-action'))return true;
    return !!el.closest(compactScopes);
  }
  function install(document, options = {}) {
    const selector = 'button,[role="button"],[role="tab"],h1,h2,h3,.set-nav-item,.du-empty-mark';
    const icon = options.icon || svg;
    const svgNodeCache = new Map();
    const queue = new Set(), autoLabels = new WeakMap(), compactLabels = new WeakMap(), decoratedSig = new WeakMap(); let scheduled = false, stopped = false;
    const elemSig = el => (el.textContent || '') + '\0' + (el.getAttribute('data-action-icon') || '') + '\0' + (el.getAttribute('data-dl-state') || '') + '\0' + (el.getAttribute('aria-label') || '') + '\0' + (el.getAttribute('data-compact-action') || '') + '\0' + (el.getAttribute('data-keep-action-label') || '') + '\0' + el.childElementCount;
    const decorateIcon = el => {
      if (!el.isConnected || options.shouldDecorate?.(el)===false || el.closest('[data-no-action-icon],.deck-chapters,.chat-msg,.chat-line,.lc-msg,.dm-chap-list')) return false;
      const sig = elemSig(el);
      if (decoratedSig.get(el) === sig) return false;
      const own = el.querySelector(':scope > .dk-action-icon');
      // Existing site marks, custom icons, thumbnails and icon glyphs keep their layout.
      const text = el.textContent.trim(), heading = el.matches('h1,h2,h3,[role="tab"],.set-nav-item');
      const glyph=glyphIcon(text);
      // Compact actions need centering rather than the leading-icon layout
      // used by labeled buttons. Recompute on every label/state change.
      const control = el.matches('button,[role="button"]');
      const wantIconOnly = control && (!!glyph?.only || (!text && !!el.querySelector(':scope > svg, :scope > .dk-ic, :scope > .dk-plat')));
      if (el.classList.contains('dk-icon-only') !== wantIconOnly) el.classList.toggle('dk-icon-only', wantIconOnly);
      const autoLabel=autoLabels.get(el);
      if(!glyph?.only&&autoLabel){if(el.getAttribute('aria-label')===autoLabel)el.removeAttribute('aria-label');autoLabels.delete(el);}
      const existing=[...el.children].some(child => child !== own && (child.matches('svg,img,.dk-ic,.dk-plat,.menu-pin,.avatar') || child.querySelector('svg,img')));
      if(existing&&(!glyph||!el.querySelector(':scope > svg'))){if(own){own.remove();el.classList.remove('has-action-icon');}decoratedSig.set(el, elemSig(el));return true;}
      if(glyph&&!el.querySelector('.dk-icon-glyph')){
        const walker=document.createTreeWalker(el,document.defaultView.NodeFilter.SHOW_TEXT);let node;
        while((node=walker.nextNode())){if(!node.textContent.trim())continue;const start=node.textContent.indexOf(glyph.mark);if(start<0)break;let end=start+glyph.mark.length;if(node.textContent[end]==='\ufe0f')end++;const hidden=document.createElement('span');hidden.className='dk-icon-glyph';hidden.setAttribute('aria-hidden','true');hidden.textContent=node.textContent.slice(0,end);node.replaceWith(hidden,document.createTextNode(node.textContent.slice(end)));break;}
      }
      if(glyph?.only&&(!el.hasAttribute('aria-label')||el.getAttribute('aria-label')===autoLabel)){
        const label=el.title||el.getAttribute('data-tip')||GLYPH_LABELS[glyph.icon]||glyph.icon;
        if(el.getAttribute('aria-label')!==label)el.setAttribute('aria-label',label);autoLabels.set(el,label);
      }
      if(existing){decoratedSig.set(el, elemSig(el));return true;}
      if(!glyph&&/^[+＋▶►⏵★☆↻⟳⧉○●⌖⚙]/u.test(text)){if(own)own.remove();decoratedSig.set(el, elemSig(el));return true;}
      const explicit = el.getAttribute('data-action-icon');
      const stateIcon=({all:'filter',downloading:'download',complete:'check',stopped:'pause',queued:'queue',metadata:'info',stalled:'clock',problem:'info'})[el.getAttribute('data-dl-state')];
      const name = typeof paths[explicit] === 'string' ? explicit : stateIcon || glyph?.icon || infer(text, heading) || (!heading && !text ? infer(el.getAttribute('aria-label') || el.title) : '');
      if (!name || (!glyph&&/^(?:[\d\s.,:%+−–\-×x/]+|[▶►⏵⏸⏹×✕✓✔★☆↻⟳…⋯]+)$/u.test(text))) {
        if (own) { own.remove(); el.classList.remove('has-action-icon'); }
        decoratedSig.set(el, elemSig(el));
        return true;
      }
      if (own?.dataset.actionIcon === name) { decoratedSig.set(el, elemSig(el)); return true; }
      own?.remove();
      let tpl = svgNodeCache.get(name);
      if (tpl === undefined) {
        const html = icon(name, 'dk-action-icon');
        if (html) {
          const holder = document.createElement('span');
          holder.innerHTML = html;
          tpl = holder.firstElementChild || null;
          if (tpl) {
            tpl.classList.add('dk-action-icon');
            tpl.dataset.actionIcon = name;
            tpl.setAttribute('aria-hidden', 'true');
            tpl.setAttribute('focusable', 'false');
          }
        } else {
          tpl = null;
        }
        svgNodeCache.set(name, tpl);
      }
      const image = tpl ? tpl.cloneNode(true) : null;
      if(!image){decoratedSig.set(el, elemSig(el));return true;}
      el.prepend(image);
      if (!el.classList.contains('has-action-icon')) el.classList.add('has-action-icon');
      if (control && !text && !el.classList.contains('dk-icon-only')) el.classList.add('dk-icon-only');
      decoratedSig.set(el, elemSig(el));
      return true;
    };
    const compact = el => {
      if(!el.isConnected||options.shouldDecorate?.(el)===false)return false;
      const wanted=compactEligible(el)&&!!el.querySelector(':scope > svg, :scope > .dk-ic');
      const changed=el.classList.contains('dk-compact-action')!==wanted;
      if(changed)el.classList.toggle('dk-compact-action',wanted);
      if(!wanted)return changed;
      const label=actionText(el).replace(/^[^\p{L}\p{N}]+/u,'')||el.getAttribute('aria-label')||el.title||el.getAttribute('data-tip')||'';
      const previous=compactLabels.get(el)||{},aria=el.getAttribute('aria-label');
      if(label&&(!aria||aria===previous.aria)){
        if(aria!==label)el.setAttribute('aria-label',label);
        previous.aria=label;
      }
      // The tooltip owner temporarily removes title while its bubble is open.
      const authoredTip=el.getAttribute('data-tip')||el.getAttribute('data-orig-title')||el.getAttribute('data-deck-tip-title');
      if(label&&!authoredTip&&(!el.title||el.title===previous.title)){
        if(el.title!==label)el.title=label;
        previous.title=label;
      }
      compactLabels.set(el,previous);
      return changed;
    };
    let rafId = 0;
    const scheduleFlush = () => {
      if (scheduled || stopped) return;
      scheduled = true;
      const win = document.defaultView;
      if (win && typeof win.requestAnimationFrame === 'function') rafId = win.requestAnimationFrame(flush);
      else queueMicrotask(flush);
    };
    const flush = () => {
      scheduled=false;rafId=0;if(stopped)return;let changed=false;
      for(const el of queue){
        const ran = decorateIcon(el);
        if (ran !== false) {
          changed = compact(el) || changed;
          decoratedSig.set(el, elemSig(el));
        }
      }
      queue.clear();if(changed)options.onCompactChange?.();
    };
    const enqueue = root => {
      if (!root || root.nodeType !== 1) return;
      if (root.hasAttribute?.('data-no-action-icon')) return;
      if (root.matches(selector)) queue.add(root);
      root.querySelectorAll(selector).forEach(el => { if (!el.hasAttribute('data-no-action-icon')) queue.add(el); });
      if (queue.size) scheduleFlush();
    };
    const observer = new document.defaultView.MutationObserver(records => {
      for (const record of records) {
        const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        const owner = target?.closest(selector);if(owner && !owner.hasAttribute('data-no-action-icon'))queue.add(owner);
        for (const node of record.addedNodes || []) {
          if(node.nodeType===1&&!node.hasAttribute('data-no-action-icon')&&!node.matches('svg,path,.dk-action-icon,.menu-pin'))enqueue(node);
        }
      }
      if (queue.size) scheduleFlush();
    });
    observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-action-icon','aria-label','data-compact-action','data-keep-action-label']});
    enqueue(document.body);
    return { refresh: (root=document.body) => enqueue(root), dispose: () => {stopped=true;if(rafId)document.defaultView?.cancelAnimationFrame?.(rafId);observer.disconnect();queue.clear();} };
  }
  const api = {paths,svg,infer,monochrome,glyphIcon,compactEligible,install};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckActionIcons=api;
})(typeof window === 'object' ? window : globalThis);
