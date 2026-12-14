'use strict';
// Silence physical output while preserving the media/audio graph for QA.
const electron = require('playwright-core')._electron;
if (!electron.__deckSilent) {
  const launch = electron.launch.bind(electron);
  electron.launch = options => {
    const env = {...process.env, ...options.env};
    delete env.ELECTRON_RUN_AS_NODE;
    return launch({...options, args: ['--mute-audio', ...options.args], env});
  };
  electron.__deckSilent = true;
}
