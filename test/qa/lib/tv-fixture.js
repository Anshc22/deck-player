'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function resolveTvFixture(preferredPath) {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const playableDir = path.join(appData, 'Deck', 'playable');
  let firstPlayable = '';
  try {
    if (fs.existsSync(playableDir)) {
      const match = fs.readdirSync(playableDir).find(f => /\.(mkv|mp4)$/i.test(f));
      if (match) firstPlayable = path.join(playableDir, match);
    }
  } catch (_) {}
  const candidates = [
    process.env.DECK_TV_FIXTURE,
    preferredPath,
    firstPlayable
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return preferredPath || firstPlayable;
}

module.exports = { resolveTvFixture };
