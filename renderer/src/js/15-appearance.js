  // ——— Shared state (declared first so every later chunk can use it) ———
  const DECK25 = {
    themeAuto: 'off',
    themeDay: 'day',
    themeNight: 'default',
    density: 'comfortable',
    fontScale: 1,
    accent: '',
    watchdog: true,
    watchdogReload: true,
    globalHotkeys: false,
    rememberBounds: true,
    effectiveDensity: 'comfortable'
  };
  // true inside the second window (video wall / control deck) — read-only view
  const DECK25_SECONDARY = (() => {
    try { return !!(new URLSearchParams(location.search).get('deckwindow')); } catch (e) { return false; }
  })();
  // Theme catalog: single source for the gallery, the settings selects,
  // the auto day/night pairs and the per-theme matching accent.
  // bg drives the gallery swatch chip (the html.theme-* rules only match
  // <html>, so swatches get their colors as inline variables instead).
  const DECK_THEME_CATALOG = [
    { id: 'default', label: 'Default', accent: '', bg: '#12151a' },
    { id: 'midnight', label: 'Midnight', accent: '#6ea8fe', bg: '#0a0c10' },
    { id: 'ember', label: 'Ember', accent: '#ff8a5b', bg: '#1a1210' },
    { id: 'forest', label: 'Forest', accent: '#5dca8a', bg: '#0e1410' },
    { id: 'mono', label: 'Mono', accent: '#dddddd', bg: '#111111' },
    { id: 'slate', label: 'Slate', accent: '#7cc7ff', bg: '#0b0f14' },
    { id: 'sunset', label: 'Sunset', accent: '#ff9ecb', bg: '#1b1020' },
    { id: 'ocean', label: 'Ocean', accent: '#4fe3c1', bg: '#071a1e' },
    { id: 'rose', label: 'Rose', accent: '#ff8fa3', bg: '#1c1013' },
    { id: 'crimson', label: 'Crimson', accent: '#ff4d5e', bg: '#160a0e' },
    { id: 'violet', label: 'Violet', accent: '#a78bfa', bg: '#120e1c' },
    { id: 'teal', label: 'Teal', accent: '#2dd4bf', bg: '#08211f' },
    { id: 'amber', label: 'Amber', accent: '#fbbf24', bg: '#1c1408' },
    { id: 'frost', label: 'Frost', accent: '#7cc7ff', bg: '#0a1218' },
    { id: 'sakura', label: 'Sakura', accent: '#ff9ecb', bg: '#1e101a' },
    { id: 'lime', label: 'Lime', accent: '#a3e635', bg: '#101a0a' },
    { id: 'copper', label: 'Copper', accent: '#e8935a', bg: '#1a100a' },
    { id: 'sand', label: 'Sand (light)', accent: '#d97706', bg: '#f4ecdd', light: true },
    { id: 'mint', label: 'Mint (light)', accent: '#10b981', bg: '#eef7f0', light: true },
    { id: 'day', label: 'Day (light)', accent: '', bg: '#f2f4f7', light: true },
    { id: 'paper', label: 'Paper (light)', accent: '', bg: '#f6f1e7', light: true },
    { id: 'obsidian', label: 'Obsidian (OLED)', accent: '#e8e8e8', bg: '#000000' },
    { id: 'graphite', label: 'Graphite', accent: '#22d3ee', bg: '#16181d' },
    { id: 'espresso', label: 'Espresso', accent: '#d6a35c', bg: '#140e0a' },
    { id: 'burgundy', label: 'Burgundy', accent: '#fb4d6d', bg: '#170a0e' },
    { id: 'plum', label: 'Plum', accent: '#d946ef', bg: '#180e1c' },
    { id: 'indigo', label: 'Indigo', accent: '#818cf8', bg: '#0c0f1e' },
    { id: 'tokyo', label: 'Tokyo Night', accent: '#7aa2f7', bg: '#1a1b26' },
    { id: 'abyss', label: 'Abyss', accent: '#38bdf8', bg: '#050b14' },
    { id: 'pine', label: 'Pine', accent: '#34d399', bg: '#07130e' },
    { id: 'moss', label: 'Moss', accent: '#a3b802', bg: '#121004' },
    { id: 'bronze', label: 'Bronze', accent: '#cd8c3c', bg: '#150f06' },
    { id: 'rust', label: 'Rust', accent: '#c2571f', bg: '#150b06' },
    { id: 'dracula', label: 'Dracula', accent: '#bd93f9', bg: '#282a36' },
    { id: 'gruvbox', label: 'Gruvbox', accent: '#fabd2f', bg: '#282828' },
    { id: 'monokai', label: 'Monokai', accent: '#f92672', bg: '#272822' },
    { id: 'solarized', label: 'Solarized Dark', accent: '#268bd2', bg: '#002b36' },
    { id: 'catppuccin', label: 'Catppuccin', accent: '#cba6f7', bg: '#1e1e2e' },
    { id: 'twitch', label: 'Twitch', accent: '#a970ff', bg: '#0e0a1a' },
    { id: 'youtube', label: 'YouTube', accent: '#ff3355', bg: '#14090b' },
    { id: 'kick', label: 'Kick', accent: '#53fc18', bg: '#0a1206' },
    { id: 'spotify', label: 'Spotify', accent: '#1db954', bg: '#121212' },
    { id: 'terminal', label: 'Terminal', accent: '#33ff33', bg: '#000000' },
    { id: 'neon', label: 'Neon Nights', accent: '#ff2fb3', bg: '#0b0412' },
    { id: 'storm', label: 'Storm', accent: '#93c5fd', bg: '#0d1117' },
    { id: 'smoke', label: 'Smoke', accent: '#d8b26e', bg: '#121110' },
    { id: 'onyx', label: 'Onyx', accent: '#b39ddb', bg: '#08070c' },
    { id: 'snow', label: 'Snow (light)', accent: '#2563eb', bg: '#fafbfc', light: true },
    { id: 'porcelain', label: 'Porcelain (light)', accent: '#0284c7', bg: '#f4f7f9', light: true },
    { id: 'cream', label: 'Cream (light)', accent: '#b45309', bg: '#fffdf5', light: true },
    { id: 'sky', label: 'Sky (light)', accent: '#0ea5e9', bg: '#e3f2fd', light: true },
    { id: 'blush', label: 'Blush (light)', accent: '#db2777', bg: '#fdf2f5', light: true },
    { id: 'lavender', label: 'Lavender (light)', accent: '#7c3aed', bg: '#f4f1fa', light: true },
    { id: 'peach', label: 'Peach (light)', accent: '#ea580c', bg: '#fff5ec', light: true },
    { id: 'glacier', label: 'Glacier (light)', accent: '#0891b2', bg: '#f0f9fa', light: true },
    { id: 'sage', label: 'Sage (light)', accent: '#4d7c0f', bg: '#f2f5ec', light: true },
    { id: 'lemon', label: 'Lemon (light)', accent: '#a16207', bg: '#fefce8', light: true },
    { id: 'sepia', label: 'Sepia (light)', accent: '#92400e', bg: '#efe6d4', light: true },
    { id: 'solarized-light', label: 'Solarized Light', accent: '#268bd2', bg: '#fdf6e3', light: true },
    { id: 'catppuccin-latte', label: 'Catppuccin Latte', accent: '#8839ef', bg: '#eff1f5', light: true },
    { id: 'meadow', label: 'Meadow (light)', accent: '#65a30d', bg: '#f4f7e4', light: true }
  ];
  // Palette themes: full colour sets applied as inline variables (no CSS
  // class), the same way custom themes from the theme editor are applied.
  // [id, label, bg, panels, inset, borders, text, dimText, accent, live/alert]
  [
    ['nord', 'Nord', '#2e3440', '#3b4252', '#272c36', '#4c566a', '#eceff4', '#a3adbf', '#88c0d0', '#bf616a'],
    ['one-dark', 'One Dark', '#282c34', '#2f343f', '#21252b', '#3e4451', '#dcdfe4', '#9aa1ad', '#61afef', '#e06c75'],
    ['ayu-mirage', 'Ayu Mirage', '#1f2430', '#272d38', '#191e2a', '#363c4a', '#cccac2', '#8a9199', '#ffcc66', '#f28779'],
    ['ayu-dark', 'Ayu Dark', '#0b0e14', '#131721', '#07090d', '#232834', '#bfbdb6', '#7f8590', '#e6b450', '#f07178'],
    ['everforest', 'Everforest', '#2d353b', '#343f44', '#232a2e', '#475258', '#d3c6aa', '#9da9a0', '#a7c080', '#e67e80'],
    ['kanagawa', 'Kanagawa', '#1f1f28', '#2a2a37', '#16161d', '#363646', '#dcd7ba', '#a6a69c', '#7e9cd8', '#ff5d62'],
    ['rose-pine', 'Rosé Pine', '#191724', '#1f1d2e', '#12101a', '#403d52', '#e0def4', '#908caa', '#c4a7e7', '#eb6f92'],
    ['rose-pine-moon', 'Rosé Pine Moon', '#232136', '#2a273f', '#1b1929', '#44415a', '#e0def4', '#908caa', '#ea9a97', '#eb6f92'],
    ['night-owl', 'Night Owl', '#011627', '#0b2942', '#010e1a', '#1d3b53', '#d6deeb', '#8badc1', '#82aaff', '#ef5350'],
    ['synthwave', 'Synthwave ’84', '#262335', '#2f2a44', '#1a1726', '#463c63', '#f4eee4', '#b6b1c9', '#ff7edb', '#fede5d'],
    ['cobalt', 'Cobalt', '#193549', '#1f4662', '#122738', '#2b5876', '#ffffff', '#aac4d8', '#ffc600', '#ff628c'],
    ['palenight', 'Palenight', '#292d3e', '#32374d', '#1f2233', '#444a66', '#d0d6f0', '#959dcb', '#c792ea', '#f07178'],
    ['material-ocean', 'Material Ocean', '#0f111a', '#181a29', '#090b10', '#262a3d', '#e6e9f5', '#8f93a2', '#84ffff', '#ff5370'],
    ['github-dark', 'GitHub Dark', '#0d1117', '#161b22', '#010409', '#30363d', '#e6edf3', '#8d96a0', '#2f81f7', '#f85149'],
    ['vscode-dark', 'VS Code Dark', '#1e1e1e', '#252526', '#181818', '#3c3c3c', '#d4d4d4', '#9d9d9d', '#3794ff', '#f14c4c'],
    ['horizon', 'Horizon', '#1c1e26', '#232530', '#16161c', '#2e303e', '#e0e0e0', '#a6a7ab', '#e95678', '#fab795'],
    ['oceanic-next', 'Oceanic Next', '#1b2b34', '#223642', '#14212a', '#343d46', '#d8dee9', '#a7adba', '#6699cc', '#ec5f67'],
    ['nightfox', 'Nightfox', '#192330', '#212e3f', '#131a24', '#39506d', '#cdcecf', '#a0a6b0', '#719cd6', '#c94f6d'],
    ['catppuccin-macchiato', 'Catppuccin Macchiato', '#24273a', '#363a4f', '#181926', '#494d64', '#cad3f5', '#a5adcb', '#c6a0f6', '#ed8796'],
    ['catppuccin-frappe', 'Catppuccin Frappé', '#303446', '#414559', '#232634', '#51576d', '#c6d0f5', '#a5adce', '#ca9ee6', '#e78284'],
    ['tokyo-storm', 'Tokyo Night Storm', '#24283b', '#2f344d', '#1d2032', '#3b4261', '#c0caf5', '#9aa5ce', '#7aa2f7', '#f7768e'],
    ['cyberpunk', 'Cyberpunk', '#0a0a12', '#14141f', '#05050a', '#2a1f3d', '#f0f0f5', '#9a9ab0', '#fcee0a', '#ff003c'],
    ['vaporwave', 'Vaporwave', '#1a1033', '#251847', '#120a24', '#3d2a6b', '#f5e6ff', '#c2a8e0', '#01cdfe', '#ff71ce'],
    ['matrix', 'Matrix', '#000800', '#031203', '#000400', '#0f2e0f', '#b8ffb8', '#5fcf5f', '#00ff41', '#00c032'],
    ['aurora', 'Aurora', '#0b1320', '#121e30', '#070d17', '#20324a', '#e3eef7', '#93a9bf', '#5eead4', '#c084fc'],
    ['volcano', 'Volcano', '#170806', '#24100b', '#0e0403', '#43190f', '#f6e6df', '#c29d8f', '#ff6b2b', '#ffd23f'],
    ['galaxy', 'Galaxy', '#0c0a1f', '#16133a', '#070614', '#2b2560', '#ece9ff', '#a59fd6', '#8b7bff', '#ff5fa2'],
    ['cherry', 'Cherry', '#1a0b10', '#2a111a', '#10060a', '#4a1d2c', '#f8e6ec', '#c79aa8', '#ff4f81', '#ffb347'],
    ['emerald', 'Emerald', '#04150f', '#0a241b', '#020d09', '#134433', '#e2f7ef', '#90bfac', '#10b981', '#f59e0b'],
    ['sapphire', 'Sapphire', '#06102a', '#0d1b40', '#030918', '#1c3266', '#e4ecff', '#94a6d1', '#3b82f6', '#f43f5e'],
    ['gold', 'Gold', '#14110a', '#221d10', '#0c0a05', '#403620', '#f7efdc', '#bfb08c', '#e5b93f', '#ef4444'],
    ['coffee', 'Coffee', '#1b1410', '#2a1f18', '#120d0a', '#45342a', '#efe3d6', '#b8a493', '#c8965a', '#e05d44'],
    ['steel', 'Steel', '#15191e', '#1f252c', '#0e1115', '#343d47', '#e3e8ee', '#9aa5b1', '#8fb3d9', '#f97316'],
    ['arctic-night', 'Arctic Night', '#0f1724', '#172235', '#0a1019', '#273650', '#e8f1fb', '#9cb0c9', '#7dd3fc', '#fb7185'],
    ['autumn', 'Autumn', '#1a120b', '#281b10', '#110b06', '#48311c', '#f4e8d8', '#c0a688', '#e8833a', '#b91c1c'],
    ['halloween', 'Halloween', '#120d16', '#1d1424', '#0b080e', '#382844', '#f3ecf7', '#b3a2c0', '#ff7518', '#a3e635'],
    ['ice', 'Ice', '#0c1419', '#142129', '#081014', '#22394a', '#eaf6fb', '#9ab8c6', '#a5f3fc', '#f472b6'],
    ['deep-purple', 'Deep Purple', '#140a24', '#1f1236', '#0c0616', '#3a2461', '#efe6ff', '#ac9ccc', '#b388ff', '#ff80ab'],
    ['monokai-pro', 'Monokai Pro', '#2d2a2e', '#403e41', '#221f22', '#5b595c', '#fcfcfa', '#a59fa0', '#ffd866', '#ff6188'],
    ['tomorrow-night', 'Tomorrow Night', '#1d1f21', '#282a2e', '#151718', '#373b41', '#c5c8c6', '#969896', '#81a2be', '#cc6666'],
    ['iceberg', 'Iceberg', '#161821', '#1e2132', '#0f1117', '#2e3244', '#c6c8d1', '#828597', '#84a0c6', '#e27878'],
    ['zenburn', 'Zenburn', '#3f3f3f', '#4f4f4f', '#2f2f2f', '#5f5f5f', '#dcdccc', '#a6a69a', '#8cd0d3', '#cc9393'],
    ['oxocarbon', 'Oxocarbon', '#161616', '#262626', '#0b0b0b', '#393939', '#f2f4f8', '#a8a8a8', '#78a9ff', '#ee5396'],
    ['poimandres', 'Poimandres', '#1b1e28', '#252b37', '#14161f', '#303340', '#e4f0fb', '#a6accd', '#5de4c7', '#d0679d'],
    ['andromeda', 'Andromeda', '#23262e', '#2b2f3a', '#1c1e24', '#3a3f4b', '#d5ced9', '#a0a1a7', '#00e8c6', '#ee5d43'],
    ['shades-of-purple', 'Shades of Purple', '#2d2b55', '#1e1e3f', '#232045', '#4d3aa8', '#ffffff', '#a599e9', '#fad000', '#ff628c'],
    ['darcula', 'Darcula', '#2b2b2b', '#3c3f41', '#232525', '#4e5254', '#a9b7c6', '#808080', '#4a88c7', '#cc666e'],
    ['xcode-dark', 'Xcode Dark', '#1f1f24', '#292a30', '#18181c', '#3a3b42', '#ffffff', '#9a9ba3', '#41a1c0', '#fc5fa3'],
    ['midnight-blue', 'Midnight Blue', '#0a1428', '#11203d', '#060d1c', '#1e3458', '#e1e9f7', '#93a4c3', '#5b9bff', '#ff6b6b'],
    ['forest-night', 'Forest Night', '#0f1a14', '#16261d', '#0a120d', '#25402f', '#e3efe6', '#9cb4a3', '#7bd389', '#f2a65a'],
    ['blood-moon', 'Blood Moon', '#140707', '#200c0c', '#0c0404', '#3d1414', '#f5e1e1', '#c09090', '#e63946', '#f4a261'],
    ['sunset-drive', 'Sunset Drive', '#1f1029', '#2b1638', '#150a1d', '#47245c', '#fbe9f2', '#c6a2c0', '#ff8c42', '#ff3c78'],
    ['charcoal', 'Charcoal', '#1a1a1a', '#242424', '#121212', '#333333', '#ececec', '#a0a0a0', '#f5a524', '#ef4444'],
    ['olive', 'Olive', '#151509', '#212112', '#0e0e05', '#3a3a1f', '#eeeedd', '#aaa98a', '#b5c335', '#e07a5f'],
    ['outrun', 'Outrun', '#0d0221', '#190535', '#070114', '#2f0a5c', '#f7e7ff', '#b99ad4', '#ff2a6d', '#05d9e8'],
    ['mocha', 'Mocha', '#1e1914', '#2a221b', '#15110d', '#43372b', '#efe4d8', '#b6a493', '#d4a373', '#e76f51'],
    ['lagoon', 'Lagoon', '#04161a', '#0a242a', '#020d10', '#123c44', '#e0f6f7', '#8fb9bd', '#22d3ee', '#fb923c'],
    ['ultraviolet', 'Ultraviolet', '#0d0518', '#170a2b', '#08030f', '#2c1652', '#efe5ff', '#a993cf', '#9d4edd', '#ff4d6d'],
    ['mint-night', 'Mint Night', '#0b1714', '#122420', '#07100e', '#1e3d36', '#e4f5f0', '#97b8ae', '#6ee7b7', '#fca5a5'],
    ['tangerine', 'Tangerine', '#1a0f05', '#28180a', '#110a03', '#4a2c12', '#fbeee0', '#c6a586', '#ff9f1c', '#2ec4b6'],
    ['tomorrow', 'Tomorrow', '#ffffff', '#f7f7f7', '#efefef', '#d6d6d6', '#4d4d4c', '#8e908c', '#4271ae', '#c82829'],
    ['xcode-light', 'Xcode Light', '#ffffff', '#f7f7f8', '#ececef', '#d4d4d9', '#262626', '#6c6c72', '#0f68a0', '#d12f1b'],
    ['newsprint', 'Newsprint', '#f4f1ea', '#fbf9f4', '#e9e4d8', '#d2cab8', '#1d1b17', '#5c574d', '#9a3412', '#b91c1c'],
    ['quiet-light', 'Quiet Light', '#f5f5f5', '#ffffff', '#e7e7e7', '#d0d0d0', '#333333', '#6f6f6f', '#7a3e9d', '#aa3731'],
    ['rose-quartz', 'Rose Quartz', '#fbf1f3', '#ffffff', '#f3e1e6', '#e5c3cc', '#3b2228', '#7d5b63', '#c2185b', '#7b61ff'],
    ['seafoam', 'Seafoam', '#eefaf6', '#ffffff', '#dbf1ea', '#bfe3d7', '#123129', '#4e7268', '#0f9d7a', '#e4572e'],
    ['butter', 'Butter', '#fffbe6', '#ffffff', '#f7f0cc', '#e8dca3', '#2e2a14', '#6b6440', '#b08900', '#d64545'],
    ['iceberg-light', 'Iceberg Light', '#e8e9ec', '#f6f6f8', '#dcdfe7', '#c4c8d6', '#33374c', '#6b7089', '#2d539e', '#cc517a'],
    ['periwinkle', 'Periwinkle', '#f1f2fd', '#ffffff', '#e2e4f8', '#c7cbef', '#1f2147', '#585b8a', '#5b5bd6', '#e5484d'],
    ['terracotta', 'Terracotta', '#f9efe8', '#fffaf6', '#f0dfd3', '#e0c4b1', '#3a2318', '#7a5a4a', '#c0532b', '#2f7d6d'],
    ['github-light', 'GitHub Light', '#ffffff', '#f6f8fa', '#eaeef2', '#d0d7de', '#1f2328', '#59636e', '#0969da', '#cf222e'],
    ['nord-light', 'Nord Light', '#eceff4', '#f8f9fb', '#e5e9f0', '#cbd2de', '#2e3440', '#4c566a', '#5e81ac', '#bf616a'],
    ['one-light', 'One Light', '#fafafa', '#ffffff', '#eeeeef', '#d4d4d7', '#383a42', '#696c77', '#4078f2', '#e45649'],
    ['ayu-light', 'Ayu Light', '#fcfcfc', '#ffffff', '#f0f0f0', '#d8d8d8', '#5c6166', '#787b80', '#fa8d3e', '#f07171'],
    ['rose-pine-dawn', 'Rosé Pine Dawn', '#faf4ed', '#fffaf3', '#f2e9e1', '#dfdad9', '#575279', '#797593', '#907aa9', '#b4637a'],
    ['gruvbox-light', 'Gruvbox Light', '#fbf1c7', '#f9f5d7', '#ebdbb2', '#d5c4a1', '#3c3836', '#665c54', '#af3a03', '#9d0006'],
    ['everforest-light', 'Everforest Light', '#fdf6e3', '#fffbef', '#f4f0d9', '#e0dcc7', '#5c6a72', '#829181', '#8da101', '#f85552'],
    ['tokyo-day', 'Tokyo Night Day', '#e1e2e7', '#f2f3f6', '#d5d6db', '#c4c8da', '#3760bf', '#6172b0', '#2e7de9', '#f52a65'],
    ['cotton-candy', 'Cotton Candy', '#fff0f7', '#ffffff', '#fbe1ee', '#f1c4dc', '#3d2235', '#7a5a6e', '#e85d9e', '#6c63ff'],
    ['linen', 'Linen', '#faf6f0', '#fffdf9', '#f1eadf', '#e0d5c4', '#2f2a24', '#6b6155', '#8c5e3c', '#c2410c'],
    ['arctic', 'Arctic', '#f3f8fc', '#ffffff', '#e4eef6', '#c9dae8', '#13283b', '#4d667c', '#0077b6', '#e63946'],
    ['coral', 'Coral', '#fff4f0', '#ffffff', '#fde3da', '#f5c6b6', '#3a1d14', '#7d5649', '#e85a3c', '#2b8a8a'],
    ['pistachio', 'Pistachio', '#f3f8ec', '#fbfdf8', '#e6efd9', '#cfdcbc', '#253018', '#5a6b48', '#5c8a1e', '#d9480f'],
    ['notion', 'Notion', '#ffffff', '#fbfbfa', '#f1f1ef', '#e3e2e0', '#37352f', '#787774', '#2383e2', '#eb5757'],
    ['contrast-light', 'High Contrast Light', '#ffffff', '#ffffff', '#f0f0f0', '#000000', '#000000', '#222222', '#0033cc', '#cc0000'],
    ['contrast-dark', 'High Contrast Dark', '#000000', '#0a0a0a', '#000000', '#ffffff', '#ffffff', '#e0e0e0', '#ffd400', '#ff3b3b']
  ].forEach(([id, label, bg, bgRaised, bgInset, line, text, textDim, focus, tally]) => {
    const vars = { bg, bgRaised, bgInset, line, text, textDim, focus, tally };
    const light = deckHexLum(bg) > 0.5;
    DECK_THEME_CATALOG.push({ id, label: label + (light && !/light|day|dawn/i.test(label) ? ' (light)' : ''), accent: focus, bg, light, vars });
  });
  function deckHexLum(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return 0;
    const c = [0, 2, 4].map(i => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  }
  // Themes made in the theme editor: { id: 'my-…', label, vars }.
  const DECK_CUSTOM_THEMES_KEY = 'deck_custom_themes_v1';
  function deckCustomThemes() {
    try {
      const list = JSON.parse(localStorage.getItem(DECK_CUSTOM_THEMES_KEY) || '[]');
      return Array.isArray(list) ? list.filter(t => t && /^my-[a-z0-9-]+$/.test(t.id) && t.vars && /^#[0-9a-f]{6}$/i.test(t.vars.bg || '')).map(t => Object.assign({}, t, {
        custom: true, accent: t.vars.focus || '', bg: t.vars.bg, light: deckHexLum(t.vars.bg) > 0.5
      })) : [];
    } catch (e) { return []; }
  }
  function deckThemeFind(id) {
    return DECK_THEME_CATALOG.find(t => t.id === id) || deckCustomThemes().find(t => t.id === id) || null;
  }
  function deckAllThemes() { return DECK_THEME_CATALOG.concat(deckCustomThemes()); }
  function deckThemeOwnAccent(t) { return String((t && (t.accent || (t.vars && t.vars.focus))) || '').toLowerCase(); }
  // A custom accent is an override the user picked with the colour input.
  // Switching theme drops it (the new theme brings its own accent) unless it
  // was picked in the same Settings session as the theme change.
  function deckThemeDropAccent() {
    if (DECK25.accentTouched) return false;
    DECK25.accent = '';
    deckLS('deck_accent', '');
    try { deckApplyAccent(''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:drop-accent', e); }
    return true;
  }
  // After the theme class is set: palette themes add their inline colours.
  function deckThemeVarsApply(name) {
    try {
      const t = deckThemeFind(name);
      if (t && t.vars) window.DeckThemePalette.apply(t.vars);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:206', e); }
  }
  const DECK25_THEMES = DECK_THEME_CATALOG.map(t => t.id).filter(id => id !== 'default');

  function deckLS(key, val) {
    try {
      if (val === undefined) return deckPrefGet(key);
      deckPrefSet(key, val);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:214', e); }
    return null;
  }
  function deckLSBool(key, dflt) {
    const v = deckLS(key);
    return v === null ? dflt : v === '1';
  }
  function deckHexRgba(hex, a) {
    try {
      const h = String(hex).replace('#', '');
      const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
      const n = parseInt(full, 16);
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    } catch (e) { return hex; }
  }

  // ——— Themes + automatic day / night switching ———
  function deckIsDayNow() {
    const h = new Date().getHours();
    return h >= 7 && h < 19;
  }
  function deckSystemLight() {
    try { return window.matchMedia('(prefers-color-scheme: light)').matches; } catch (e) { return false; }
  }
  function deckEffectiveTheme() {
    const manual = deckLS('deck_theme') || 'default';
    let name = manual;
    if (DECK25.themeAuto === 'time') name = deckIsDayNow() ? DECK25.themeDay : DECK25.themeNight;
    else if (DECK25.themeAuto === 'system') name = deckSystemLight() ? DECK25.themeDay : DECK25.themeNight;
    // A deleted custom theme falls back instead of leaving the app unstyled.
    return deckThemeFind(name) ? name : 'default';
  }
  // Theme class (built-ins only) + light marker + palette colours.
  function deckThemeClassSet(name) {
    const cl = document.documentElement.classList;
    DECK25_THEMES.forEach(t => cl.remove('theme-' + t));
    const t = deckThemeFind(name);
    if (name && name !== 'default' && t && !t.custom) cl.add('theme-' + name);
    cl.toggle('theme-light', deckThemeIsLight(name));
    cl.toggle('theme-palette', !!(t && t.vars));
    deckThemeVarsApply(name);
  }
  function deckThemeIsLight(name) {
    try { return !!((deckThemeFind(name) || {}).light); } catch (e) { return false; }
  }
  // Resolved light/dark is shared by main, native controls and other windows.
  function deckThemeResolvedLight(name) {
    try {
      if (deckThemeIsLight(name)) return true;
      const bg = String((deckThemeFind(name) || {}).bg || '');
      const m = /^#([0-9a-f]{6})$/i.exec(bg.trim());
      if (!m) return false;
      const r = parseInt(m[1].slice(0, 2), 16) / 255, g = parseInt(m[1].slice(2, 4), 16) / 255, b = parseInt(m[1].slice(4, 6), 16) / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return lum > 0.6;
    } catch (e) { return false; }
  }
  function deckApplyEffectiveTheme() {
    try { window.DeckThemePalette.reset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:272', e); }
    const name = deckEffectiveTheme();
    deckThemeClassSet(name);
    DECK25.effectiveTheme = name;
    // reset() clears the inline --focus too, so restore a custom accent before
    // deriving the readable text/ink colours from it.
    if (DECK25.accent) deckApplyAccent(DECK25.accent);
    let palette = null;
    try { palette = window.DeckThemePalette.ensureReadable(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:279', e); }
    // Resolved light/dark flag in shared storage: same-origin windows (the
    // Torrent Browser) follow it without needing the theme catalog.
    try { deckLS('deck_theme_light', deckThemeResolvedLight(name) ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:282', e); }
    try { if (typeof deckPrefsFlush === 'function') deckPrefsFlush(); } catch (_e) { deckDebugCatch('15-appearance', _e); }
    try { deckBroadcastTheme(palette); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:283', e); }
    return name;
  }
  // Settings is the single source of truth. Push the RESOLVED theme (not the
  // mode name, so system/time auto follows correctly) to the main-process hub,
  // which relays it to every secondary window. Secondary windows and PiP never
  // broadcast — they only apply. Deduped so clock ticks don't spam IPC.
  let deckThemeLastBroadcast = '';
  function deckSharedThemePayload(precomputedPalette) {
    try {
      const name = deckEffectiveTheme();
      return { theme: name || 'default', light: deckThemeResolvedLight(name), accent: DECK25.accent || '', palette: precomputedPalette || window.DeckThemePalette.read() };
    } catch (e) { return { theme: 'default', light: false, accent: '' }; }
  }
  function deckBroadcastTheme(precomputedPalette) {
    try { if (typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) return false; } catch (e) { return false; }
    try { if (new URLSearchParams(location.search).get('pip') === '1') return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:299', e); }
    let payload = null;
    try {
      payload = deckSharedThemePayload(precomputedPalette);
      const sig = JSON.stringify(payload);
      if (sig === deckThemeLastBroadcast) return false;
      deckThemeLastBroadcast = sig;
      try { localStorage.setItem('deck_theme_palette_v1', JSON.stringify(payload.palette)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:306', e); }
      if (window.deck && window.deck.themeBroadcast) window.deck.themeBroadcast(payload);
      return true;
    } catch (e) { return false; }
  }
  // Apply a hub payload ({ theme, light, accent }) in a secondary window or PiP.
  function deckApplySharedTheme(t) {
    try {
      if (!t || typeof t !== 'object') return false;
      try { window.DeckThemePalette.reset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:315', e); }
      const name = String(t.theme || 'default');
      deckThemeClassSet(name);
      // Every light theme uses the same marker in every Deck window. PiP has
      // its own storage (no custom themes there): trust the payload's flag.
      if (t.light && !deckThemeFind(name)) document.documentElement.classList.add('theme-light');
      DECK25.effectiveTheme = name;
      if (t.accent !== undefined) deckApplyAccent(t.accent || '');
      try { if (t.palette) window.DeckThemePalette.apply(t.palette); else window.DeckThemePalette.ensureReadable(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:323', e); }
      return true;
    } catch (e) { return false; }
  }
  function deckWireThemeSync() {
    // Live follow for Deck-bundle windows (wall / control / panels / PiP).
    try {
      if (window.deck && window.deck.onThemeApply) window.deck.onThemeApply((d) => { try { deckApplySharedTheme(d); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:330', e); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:331', e); }
    try {
      // PiP lives in its own session partition: no shared localStorage, so pull
      // the current theme once at boot (later changes arrive via onThemeApply).
      if (new URLSearchParams(location.search).get('pip') === '1' && window.deck && window.deck.themeCurrent) {
        window.deck.themeCurrent().then((d) => { try { if (d && d.theme) deckApplySharedTheme(d.theme); } catch (err) { if (typeof deckWarn === 'function') deckWarn('15-appearance:336', err); } }).catch(() => {});
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:338', e); }
    // Same-origin + same-session windows (second windows, panels, Torrent
    // Browser) share localStorage: a Settings write lands here via storage
    // events with no restart. In the main window this also re-broadcasts, so a
    // shared-storage write from the Torrent palette still reaches PiP + hub.
    try {
      window.addEventListener('storage', (e) => {
        try {
          const k = e && e.key;
          if (!k || (k !== 'deck_theme' && k !== 'deck_theme_auto' && k !== 'deck_theme_day' && k !== 'deck_theme_night' && k !== 'deck_accent' && k !== 'deck_theme_light')) return;
          deckLoadAllPrefs();
          deckApplyEffectiveTheme();
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('15-appearance:350', err); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:352', e); }
  }
  // Keep the existing applyTheme() contract (manual pick + persistence), but let
  // the auto switcher win while it is enabled.
  const __deckApplyTheme = applyTheme;
  applyTheme = function (name) {
    const before = deckLS('deck_theme') || 'default';
    __deckApplyTheme(name);
    if ((name || 'default') !== before) deckThemeDropAccent();
    deckApplyEffectiveTheme();
    return deckEffectiveTheme();
  };
  function deckCycleTheme() {
    const pool = deckAllThemes().map(t => t.id);
    const cur = deckEffectiveTheme();
    const next = pool[(pool.indexOf(cur) + 1) % pool.length] || 'default';
    if (DECK25.themeAuto === 'off') {
      applyTheme(next);
    } else {
      // Auto mode: retune whichever half of the day/night pair is active.
      if (deckIsDayNow()) { DECK25.themeDay = next; deckLS('deck_theme_day', next); }
      else { DECK25.themeNight = next; deckLS('deck_theme_night', next); }
      deckApplyEffectiveTheme();
    }
    return next;
  }
  function deckWatchClock() {
    clearInterval(DECK25._clock);
    DECK25._clock = setInterval(() => {
      if (DECK25.themeAuto === 'time') deckApplyEffectiveTheme();
    }, 60000);
    try {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      const fn = () => { if (DECK25.themeAuto === 'system') deckApplyEffectiveTheme(); };
      if (mq.addEventListener) mq.addEventListener('change', fn);
      else if (mq.addListener) mq.addListener(fn);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:386', e); }
  }
  // ——— Density (small windows) ———
  function deckApplyDensity(mode) {
    const cl = document.documentElement.classList;
    cl.remove('density-compact', 'density-ultra');
    let eff = mode;
    if (mode === 'auto') eff = window.innerWidth < 1000 ? 'compact' : 'comfortable';
    if (eff === 'compact') cl.add('density-compact');
    else if (eff === 'ultra') cl.add('density-ultra');
    DECK25.effectiveDensity = eff;
    return eff;
  }

  // ——— Font size, independent of the UI scale ———
  function deckApplyFontScale(v) {
    const n = Math.max(0.7, Math.min(1.6, parseFloat(v) || 1));
    document.documentElement.style.setProperty('--font-scale', String(n));
    return n;
  }

  // ——— Accent colour ———
  // The accent the current theme paints with (what the picker should show
  // when no custom accent is set). Colour inputs need #rrggbb.
  function deckThemeAccentNow() {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue('--focus').trim();
      if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
      if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v.slice(1).split('').map(c => c + c).join('').toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:415', e); }
    return '#ffb64a';
  }
  function deckApplyAccent(color) {
    const root = document.documentElement.style;
    if (!color) {
      root.removeProperty('--focus');
      root.removeProperty('--accent-soft');
      // Palette themes carry their accent inline: put it back.
      try { const t = deckThemeFind(DECK25.effectiveTheme); if (t && t.vars && t.vars.focus) root.setProperty('--focus', t.vars.focus); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:424', e); }
      return '';
    }
    root.setProperty('--focus', color);
    root.setProperty('--accent-soft', deckHexRgba(color, 0.35));
    return color;
  }

  // ——— Settings modal wiring for the appearance block ———
  function deckEl(id) { return document.getElementById(id); }
  // Theme selects are rebuilt from the catalog (single source of truth).
  // Theme selects are rebuilt from the catalog (single source of truth):
  // dark / light built-ins, then the themes made in the editor.
  function deckThemeOptionsHtml() {
    const opt = t => '<option value="' + escHtml(t.id) + '">' + escHtml(t.label) + '</option>';
    const ord = (arr) => arr.slice().sort((a, b) => String(a.label || a.id || '').localeCompare(String(b.label || b.id || ''), undefined, { sensitivity: 'base' }));
    const mine = deckCustomThemes();
    return '<optgroup label="Dark">' + ord(DECK_THEME_CATALOG.filter(t => !t.light)).map(opt).join('') + '</optgroup>' +
      '<optgroup label="Light">' + ord(DECK_THEME_CATALOG.filter(t => t.light)).map(opt).join('') + '</optgroup>' +
      (mine.length ? '<optgroup label="My themes">' + ord(mine).map(opt).join('') + '</optgroup>' : '');
  }
  window.addEventListener('deck-actions-sort-changed', () => {
    try { deckFillThemeSelects(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:sort-changed', e); }
  });
  function deckFillThemeSelects() {
    try {
      const html = deckThemeOptionsHtml();
      [['setTheme', 'default'], ['setThemeDay', 'day'], ['setThemeNight', 'default']].forEach(([id, fb]) => {
        const sel = deckEl(id);
        if (!sel) return;
        const cur = sel.value || deckLS(id === 'setTheme' ? 'deck_theme' : (id === 'setThemeDay' ? 'deck_theme_day' : 'deck_theme_night')) || fb;
        sel.innerHTML = html;
        sel.value = cur;
        if (!sel.value) sel.value = fb;
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:455', e); }
  }
  let deckThemePreviewState = null;  function deckThemeSnapshot() {
    return { theme: DECK25.effectiveTheme || deckEffectiveTheme(), accent: DECK25.accent || '' };
  }
  function deckThemePreviewVisual(name, accent) {
    try {
      // Inline palette values from the previous theme would override the
      // previewed theme's class colours; recompute them for this one.
      try { window.DeckThemePalette.reset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:464', e); }
      deckThemeClassSet(name);
      DECK25.effectiveTheme = name || 'default';
      deckApplyAccent(accent || '');
      try { window.DeckThemePalette.ensureReadable(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:468', e); }
      DECK25.effectiveTheme = name || 'default';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:470', e); }
  }
  function deckThemeRestoreVisual(snap) {
    try {
      const nextAccent = (snap && snap.accent) || '';
      const curName = DECK25.effectiveTheme || '';
      const wantName = deckEffectiveTheme();
      const unchanged = !DECK25.accentTouched && (DECK25.accent || '') === nextAccent && curName === wantName;
      DECK25.accent = nextAccent;
      DECK25.accentTouched = false;
      if (unchanged) return;
      deckApplyAccent(snap.accent);
      deckApplyEffectiveTheme();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:476', e); }
  }
  // Swatch colours come from the theme itself (the html.theme-* rules only
  // match <html>, so a swatch would otherwise show the ACTIVE theme).
  function deckThemeSwatchStyle(b, t) {
    const v = t.vars || {};
    const focus = t.accent || v.focus || ({ default: '#ffb64a', day: '#1f6feb', paper: '#a8641b' }[t.id] || '#ffb64a');
    b.style.setProperty('--sw-bg', v.bg || t.bg || '#12151a');
    b.style.setProperty('--sw-raised', v.bgRaised || 'color-mix(in srgb, ' + (t.bg || '#12151a') + ' 82%, ' + (t.light ? '#000' : '#fff') + ')');
    b.style.setProperty('--sw-text', v.text || (t.light ? '#1a1f27' : '#e9e7e0'));
    b.style.setProperty('--sw-focus', focus);
    // Older hooks read the swatch's own --bg / --focus.
    b.style.setProperty('--bg', v.bg || t.bg || '#12151a');
    b.style.setProperty('--focus', focus);
  }
  function deckOpenThemeGallery() {
    try {
      document.querySelectorAll('#themeGalleryModal').forEach(m => m.remove());
      if (!deckThemePreviewState) deckThemePreviewState = deckThemeSnapshot();
      let galleryPreviewState = deckThemeSnapshot();
      const startTheme = deckEffectiveTheme();
      let pending = startTheme;
      let pendingAccent = (deckThemeFind(startTheme) || {}).accent || '';
      let filter = 'all', query = '';
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'themeGalleryModal';
      bd.innerHTML = '<div class="modal theme-gallery" style="width:min(820px,100%)"><h2>Theme gallery</h2>' +
        '<p class="hint">Click or ← → ↑ ↓ to preview · Enter applies and stays open · Close reverts anything unapplied. ✎ edits a theme of yours; Customize builds a new one from the preview.</p>' +
        '<div class="tg-bar"><input type="search" id="themeSearch" aria-label="Search themes" placeholder="Search themes…" autocomplete="off" spellcheck="false">' +
        '<span class="tg-filters" role="tablist">' + [['all', 'All'], ['dark', 'Dark'], ['light', 'Light'], ['mine', 'Mine']].map(([k, l]) =>
          '<button type="button" class="pin-btn" data-filter="' + k + '" role="tab">' + l + ' <em></em></button>').join('') + '</span>' +
        '<span class="tg-tools"><button type="button" class="pin-btn" id="themeNew">New theme…</button><button type="button" class="pin-btn" id="themeCustomize">Customize this…</button></span></div>' +
        '<div id="themeGrid" class="theme-grid"></div><p class="hint tg-empty" hidden>No theme matches.</p>' +
        '<div class="actions"><button type="button" id="themeGalCancel">Close</button>' +
        '<button type="button" class="primary" id="themeGalSave">Apply</button></div></div>';
      document.body.appendChild(bd);
      const grid = bd.querySelector('#themeGrid');
      const paint = () => {
        grid.querySelectorAll('.theme-swatch').forEach(b => {
          b.classList.toggle('on', b.dataset.theme === pending);
          b.setAttribute('aria-pressed',String(b.dataset.theme === pending));
        });
        const customize=bd.querySelector('#themeCustomize'),custom=!!deckThemeFind(pending)?.custom;
        customize.textContent=custom?'Edit selected…':'Customize this…';
        customize.title=custom?'Edit this saved theme':'Create a new theme from this preview';
      };
      const previewId = (id) => {
        const t = deckThemeFind(id);
        if (!t) return false;
        pending = t.id;
        pendingAccent = t.accent || '';
        deckThemePreviewVisual(pending, pendingAccent);
        paint();
        return true;
      };
      const build = () => {
        grid.innerHTML = '';
        const all = deckAllThemes();
        const counts = { all: all.length, dark: all.filter(t => !t.light).length, light: all.filter(t => t.light).length, mine: all.filter(t => t.custom).length };
        bd.querySelectorAll('[data-filter]').forEach(b => {
          b.classList.toggle('on', b.dataset.filter === filter);
          b.setAttribute('aria-selected', b.dataset.filter === filter ? 'true' : 'false');
          b.querySelector('em').textContent = counts[b.dataset.filter];
        });
        const q = query.trim().toLowerCase();
        const shown = all.filter(t => (filter === 'all' || (filter === 'dark' && !t.light) || (filter === 'light' && t.light) || (filter === 'mine' && t.custom)) &&
          (!q || (t.label + ' ' + t.id).toLowerCase().indexOf(q) >= 0))
          .sort((a, b) => String(a.label || a.id).localeCompare(String(b.label || b.id), undefined, { sensitivity: 'base' }));
        shown.forEach(t => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'theme-swatch' + (t.custom ? ' mine' : '');
          b.dataset.theme = t.id;
          deckThemeSwatchStyle(b, t);
          b.title = t.label + (t.accent ? ' · accent ' + t.accent : '') + (t.custom ? ' · your theme' : '');
          b.innerHTML = '<span class="ts-bg" aria-hidden="true"><i>Aa</i></span><span class="ts-focus" aria-hidden="true"></span><span class="ts-name"></span>' +
            (t.custom ? '<span class="ts-edit" aria-hidden="true" title="Edit this theme">✎</span>' : '');
          b.querySelector('.ts-name').textContent = t.label;
          b.addEventListener('click', (e) => {
            if (e.target.closest('.ts-edit')) { e.stopPropagation(); openEditor(t.id, true); return; }
            previewId(t.id);
          });
          grid.appendChild(b);
        });
        bd.querySelector('.tg-empty').hidden = shown.length > 0;
        paint();
      };
      const openEditor = (id, edit) => {
        try {
          if (typeof deckOpenThemeEditor !== 'function') return;
          deckOpenThemeEditor({ from: id, edit: !!edit, onDone: (savedId) => {
            // The editor applied (or reverted) the theme itself.
            deckThemePreviewState = deckThemeSnapshot();
            if (savedId) { galleryPreviewState=deckThemeSnapshot();pending = savedId; pendingAccent = (deckThemeFind(savedId) || {}).accent || ''; filter = 'mine'; }
            else { pending = deckEffectiveTheme(); }
            build();
          } });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:568', e); }
      };
      build();
      bd.querySelector('#themeSearch').addEventListener('input', (e) => { query = e.target.value; build(); });
      bd.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.filter; build(); }));
      bd.querySelector('#themeNew').addEventListener('click', () => openEditor(pending, false));
      bd.querySelector('#themeCustomize').addEventListener('click', () => {
        const t = deckThemeFind(pending);
        openEditor(pending, !!(t && t.custom));
      });
      try {
        const cur = grid.querySelector('.theme-swatch[data-theme="' + pending + '"]');
        if (cur) { cur.focus(); cur.scrollIntoView({ block: 'nearest' }); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:581', e); }
      const applyPending = () => {
        try {
          // Auto day / night decides what shows: retune the half that is
          // active now (as the theme-cycle shortcut does), else the manual pick.
          let half = '';
          if (DECK25.themeAuto !== 'off') {
            half = (DECK25.themeAuto === 'time' ? deckIsDayNow() : deckSystemLight()) ? 'day' : 'night';
            if (half === 'day') { DECK25.themeDay = pending; deckLS('deck_theme_day', pending); }
            else { DECK25.themeNight = pending; deckLS('deck_theme_night', pending); }
          } else {
            try { localStorage.setItem('deck_theme', pending); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:584', e); }
          }
          // The theme brings its own accent — never pin it as an override.
          DECK25.accentTouched = false;
          deckThemeDropAccent();
          deckApplyEffectiveTheme();
          if (deckEl('setTheme')) { deckFillThemeSelects(); if (!half) deckEl('setTheme').value = pending; }
          if (deckEl('setThemeDay')) deckEl('setThemeDay').value = DECK25.themeDay;
          if (deckEl('setThemeNight')) deckEl('setThemeNight').value = DECK25.themeNight;
          if (deckEl('setAccent')) deckEl('setAccent').value = deckThemeAccentNow();
          errorLine.textContent = 'Theme saved: ' + ((deckThemeFind(pending) || {}).label || pending) + (half ? ' (as the ' + half + ' theme — auto day / night is on)' : '') + '.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:591', e); }
        // Stay open: the applied state becomes the new revert baseline.
        deckThemePreviewState = deckThemeSnapshot();
        galleryPreviewState = deckThemeSnapshot();
      };
      const revertClose = () => {
        try { DECK25.accent=galleryPreviewState.accent||'';deckThemePreviewVisual(galleryPreviewState.theme,galleryPreviewState.accent); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:596', e); }
        deckThemePreviewState = null;
        close();
      };
      // Arrow-key browsing: move through the grid rows, Enter applies.
      bd.addEventListener('keydown', (e) => {
        try {
          // The theme editor on top owns its own keys.
          if (document.getElementById('themeEditorModal')) return;
          // Escape is also closed globally without reverting: restore here.
          if (e.key === 'Escape') { revertClose(); return; }
          if (e.target && e.target.id === 'themeSearch') {
            if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const first = grid.querySelector('.theme-swatch'); if (first) { first.focus(); previewId(first.dataset.theme); } }
            return;
          }
          const cells = Array.from(grid.querySelectorAll('.theme-swatch'));
          if (!cells.length) return;
          const cur = cells.indexOf(document.activeElement);
          if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); applyPending(); return; }
          let d = 0;
          if (e.key === 'ArrowRight') d = 1;
          else if (e.key === 'ArrowLeft') d = -1;
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const tops = cells.map(c => c.offsetTop);
            const rows = [];
            tops.forEach((t, i) => { if (!i || t !== tops[i - 1]) rows.push(i); });
            rows.push(cells.length);
            const at = cur >= 0 ? cur : cells.findIndex(c => c.dataset.theme === pending);
            let ri = 0;
            rows.forEach((s, i) => { if (at >= s) ri = i; });
            const ni = e.key === 'ArrowDown' ? Math.min(rows.length - 2, ri + 1) : Math.max(0, ri - 1);
            const col = Math.max(0, at - rows[ri]);
            d = (rows[ni] + Math.min(col, rows[ni + 1] - rows[ni] - 1)) - at;
          } else return;
          e.preventDefault();
          const at = cur >= 0 ? cur : Math.max(0, cells.findIndex(c => c.dataset.theme === pending));
          const next = cells[(at + d + cells.length) % cells.length];
          if (next) { next.focus(); previewId(next.dataset.theme); }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('15-appearance:634', err); }
      });
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:636', e); } };
      bd.querySelector('#themeGalCancel').addEventListener('click', () => { revertClose(); });
      bd.addEventListener('click', (e) => {
        if (e.target === bd) { revertClose(); }
      });
      bd.querySelector('#themeGalSave').addEventListener('click', () => { applyPending(); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:642', e); }
  }
  function deckFillAppearanceSettings() {
    // A new Settings session: no accent picked in it yet.
    DECK25.accentTouched = false;
    try { deckFillThemeSelects(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:645', e); }
    if (deckEl('setThemeAuto')) deckEl('setThemeAuto').value = DECK25.themeAuto;
    if (deckEl('setThemeDay')) deckEl('setThemeDay').value = DECK25.themeDay;
    if (deckEl('setThemeNight')) deckEl('setThemeNight').value = DECK25.themeNight;
    if (deckEl('setDensity')) deckEl('setDensity').value = DECK25.density;
    if (deckEl('setFontScale')) deckEl('setFontScale').value = String(DECK25.fontScale);
    if (deckEl('setAccent')) deckEl('setAccent').value = DECK25.accent || deckThemeAccentNow();
    if (deckEl('setTheme')) {
      deckEl('setTheme').value = deckLS('deck_theme') || 'default';
      // Changing the dropdown previews instantly on the app; the choice is
      // only remembered when Settings is saved.
      if (!deckEl('setTheme').dataset.previewWired) {
        deckEl('setTheme').dataset.previewWired = '1';
        deckEl('setTheme').addEventListener('change', () => {
          try {
            const id = deckEl('setTheme').value || 'default';
            const t = deckThemeFind(id) || {};
            deckThemePreviewState = deckThemePreviewState || deckThemeSnapshot();
            deckThemePreviewVisual(id, t.accent || '');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:664', e); }
        });
      }
    }
  }
  function deckSaveAppearanceSettings() {
    const val = (id, fb) => (deckEl(id) ? deckEl(id).value : fb);
    DECK25.themeAuto = val('setThemeAuto', 'off');
    DECK25.themeDay = val('setThemeDay', 'day');
    DECK25.themeNight = val('setThemeNight', 'default');
    DECK25.density = val('setDensity', 'comfortable');
    DECK25.fontScale = deckApplyFontScale(val('setFontScale', 1));
    // The picker always holds a colour (its default is orange), so reading it
    // here pinned orange over every theme's own accent. The accent changes only
    // when the picker is actually used (input event) or reset.
    DECK25.accent = deckApplyAccent(DECK25.accent || '');
    deckLS('deck_theme_auto', DECK25.themeAuto);
    deckLS('deck_theme_day', DECK25.themeDay);
    deckLS('deck_theme_night', DECK25.themeNight);
    deckLS('deck_density', DECK25.density);
    deckLS('deck_font_scale', DECK25.fontScale);
    deckLS('deck_accent', DECK25.accent);
    deckApplyDensity(DECK25.density);
    deckApplyEffectiveTheme();
  }
  function deckWireAppearanceAccent() {
    // Commit an explicitly chosen accent before the other appearance settings
    // re-read it. This event runs only after the native settings write succeeds.
    deckSettingsOnCommit(deckEl('settingsSave'), () => {
      if (DECK25.accentTouched) deckLS('deck_accent', DECK25.accent || '');
    }, true);
    if (deckEl('setAccent')) {
      deckEl('setAccent').addEventListener('input', () => {
        const preview = document.getElementById('settingsModal')?.classList.contains('open');
        if (preview) deckThemePreviewState = deckThemePreviewState || deckThemeSnapshot();
        DECK25.accentTouched = true;
        DECK25.accent = deckApplyAccent(deckEl('setAccent').value);
        if (!preview) deckLS('deck_accent', DECK25.accent);
        try { window.DeckThemePalette.ensureReadable(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:694', e); }
        try { deckBroadcastTheme(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:695', e); }
      });
    }
    if (deckEl('setAccentReset')) {
      deckEl('setAccentReset').addEventListener('click', () => {
        const preview = document.getElementById('settingsModal')?.classList.contains('open');
        if (preview) deckThemePreviewState = deckThemePreviewState || deckThemeSnapshot();
        DECK25.accentTouched = true;
        DECK25.accent = '';
        if (!preview) deckLS('deck_accent', '');
        deckApplyAccent('');
        try { window.DeckThemePalette.ensureReadable(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:703', e); }
        try { deckBroadcastTheme(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:704', e); }
        if (deckEl('setAccent')) deckEl('setAccent').value = deckThemeAccentNow();
        errorLine.textContent = 'Accent reset to the theme default.';
      });
    }
    // Density "auto" needs to react when the window is narrowed.
    window.addEventListener('resize', () => {
      if (DECK25.density === 'auto') deckApplyDensity('auto');
    });
  }
  // ——— end: appearance (themes, day/night, density, font, accent) ———
  // QA hooks (test/qa/qa-theme-persist.js).
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      themeOwnAccent: (id) => deckThemeOwnAccent(deckThemeFind(id)),
      qaPinAccent: (c) => { DECK25.accent = c; deckLS('deck_accent', c); deckApplyAccent(c); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('15-appearance:qa', e); }
