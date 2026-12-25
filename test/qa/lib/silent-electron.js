'use strict';
// Silence physical output while preserving the media/audio graph for QA.
const electron = require('playwright-core')._electron;
if (!electron.__deckSilent) {
  const launch = electron.launch.bind(electron);
  electron.launch = options => {
    const env = {...process.env, ...options.env};
    delete env.ELECTRON_RUN_AS_NODE;
    // Never let QA runs touch a real remote Supabase project if a copied profile includes deck-sync-state.json.
    if (env.DECK_DISABLE_REMOTE_CLOUD_SYNC === undefined) env.DECK_DISABLE_REMOTE_CLOUD_SYNC = '1';
    return launch({...options, args: ['--mute-audio', ...options.args], env});
  };
  electron.__deckSilent = true;
}
