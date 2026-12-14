  // Settings shares one native write. Feature parts contribute native
  // values, then apply their preferences only after that write succeeds.
  const DECK_SETTINGS_READERS = [];
  let deckSettingsTask = null;
  let deckSettingsCommitErrors = null;
  let deckSettingsCommitNotices = null;
  function deckSettingsNotice(message) {
    if (deckSettingsCommitNotices) deckSettingsCommitNotices.push(message);
    else errorLine.textContent = message;
  }
  function deckSettingsReadNative(read) { DECK_SETTINGS_READERS.push(read); }
  function deckSettingsOnCommit(target, apply, capture = false) {
    target?.addEventListener('deck-settings-commit', event => {
      try { event.detail.waitUntil(apply(event)); }
      catch (error) { event.detail.waitUntil(Promise.reject(error)); }
    }, capture);
  }
  async function deckSettingsApplyFeatures() {
    const pending = [];
    deckSettingsCommitErrors = [];
    deckSettingsCommitNotices = [];
    try {
      document.getElementById('settingsSave').dispatchEvent(new CustomEvent('deck-settings-commit', {
        bubbles: true,
        detail: { waitUntil: task => pending.push(Promise.resolve(task)) }
      }));
      deckPrefsFlush();
      const results = await Promise.allSettled(pending);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      if (deckSettingsCommitErrors.length) throw deckSettingsCommitErrors[0];
      return [...deckSettingsCommitNotices, ...results.map(result => result.value?.notice).filter(Boolean)].join(' ');
    } finally { deckSettingsCommitErrors = null; deckSettingsCommitNotices = null; }
  }
