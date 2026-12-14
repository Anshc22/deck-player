'use strict';
// Local-file AI chapters: use the selected/default SRT sidecar as transcript,
// send local-file metadata, and render the result on the normal chapter strip.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/local-ai-chapters');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA_DIR = path.join(OUT, 'media');
const SRC = path.resolve('test/fixtures/selected-extensions/delayed-speech.wav');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const MEDIA = path.join(MEDIA_DIR, 'Local Chapters.wav');
fs.copyFileSync(SRC, MEDIA);
fs.writeFileSync(path.join(MEDIA_DIR, 'Local Chapters.en.srt'), [
  '1', '00:00:00,000 --> 00:00:03,000', 'English default subtitle opens the recording.', '',
  '2', '00:00:03,000 --> 00:00:06,000', 'English middle section about local files.', '',
  '3', '00:00:06,000 --> 00:00:09,500', 'English closing topic.', ''
].join('\n'));
fs.writeFileSync(path.join(MEDIA_DIR, 'Local Chapters.es.srt'), [
  '1', '00:00:00,000 --> 00:00:03,000', 'Subtitulo espanol abre la grabacion.', '',
  '2', '00:00:03,000 --> 00:00:06,000', 'Seccion media en espanol.', '',
  '3', '00:00:06,000 --> 00:00:09,500', 'Cierre en espanol.', ''
].join('\n'));

(async () => {
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    const result = await page.evaluate(async ({ media }) => {
      window.DeckStartup.all();
      localStorage.removeItem('deck_localplayer_v1');
      localStorage.setItem('deck_ai_key', 'local');
      localStorage.setItem('deck_ai_model', 'test-local-chapters');
      localStorage.setItem('deck_ai_base', 'http://127.0.0.1:1/v1');
      await window.__deck25.loadUrlSlot('file:///' + media.replace(/\\/g, '/'), 0);
      for (let n = 0; n < 100 && !window.__deck25.slotInfo(0)?.file; n++) await new Promise(r => setTimeout(r, 100));
      await new Promise(r => setTimeout(r, 900));
      const before = await window.__deck25.subAITranscript(0);
      const dir = String(window.__deck25.slotInfo(0).file || '').replace(/[\\/][^\\/]*$/, '');
      localStorage.setItem('deck_localplayer_v1', JSON.stringify({ subPref: { [dir]: { lang: 'es' } } }));
      const chosen = await window.__deck25.subAITranscript(0);
      const requests = [];
      const chat = async messages => {
        requests.push(messages);
        const user = JSON.parse(messages.find(m => m.role === 'user').content);
        const at = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
        return at(user.window.from) + ' Opening topic\n' + at(Math.max(user.window.from, user.window.to - 1)) + ' Closing topic';
      };
      const genericBefore = window.__deck25.chapterBrowserSetNative(0, [{ t: 0, title: 'Chapter 1' }, { t: 5, title: 'Chapter 2' }]) ? window.__deck25.chapters(0) : null;
      const ok = await window.__deck25.aiChapters(0, { chat });
      await new Promise(r => setTimeout(r, 300));
      return {
        before, chosen, ok, requests, genericBefore,
        strip: window.__deck25.aiStripState(0),
        native: window.__deck25.chapters ? window.__deck25.chapters(0) : null,
        browser: window.__deck25.chapterInputFor ? window.__deck25.chapterInputFor(0) : null,
        status: document.getElementById('errorLine')?.textContent || '',
        saved: window.__deck25.aiLocalSavedChapters(0),
        target: window.__deck25.aiChapterTarget(0)
      };
    }, { media: MEDIA });
    await page.screenshot({ path: path.join(OUT, 'local-ai-chapters.png'), animations: 'disabled' });
    assert.equal(errors.length, 0);
    assert.ok(result.before && result.before.segments.length >= 3);
    assert.match(JSON.stringify(result.before.segments), /English default subtitle/);
    assert.match(JSON.stringify(result.chosen.segments), /Subtitulo espanol/);
    assert.equal(result.chosen.lang, 'es');
    assert.equal(result.ok, true);
    assert.ok(result.strip.ai >= 2, 'AI chapters must paint the local chapter strip');
    assert.match(result.status, /AI chapters from the selected subtitle/);
    assert.ok(result.saved && result.saved.length >= 2);
    assert.ok(result.genericBefore && result.genericBefore[0].title === 'Chapter 1', 'test must start from generic media chapters');
    assert.ok(result.native && result.native.length >= 2, 'native chapter list must receive the AI set');
    assert.equal(/^Chapter \d+$/.test(result.native[0].title), false, 'generic media chapter labels must be replaced');
    assert.equal(result.browser && result.browser.source, 'AI generated', 'chapter browser must prefer the AI set');
    assert.equal(/^Chapter \d+$/.test(result.browser.input[0].title), false);
    const user = JSON.parse(result.requests[0].find(m => m.role === 'user').content);
    assert.match(user.transcript, /Subtitulo espanol/);
    assert.ok(user.recordingMetadata);
    assert.match(user.recordingMetadata.fileName, /Local Chapters\.wav/);
    assert.match(user.recordingMetadata.subtitle.source, /^SRT/);
    assert.equal(user.recordingMetadata.subtitle.cues >= 3, true);
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
      passed: 12, before: result.before, chosen: result.chosen, strip: result.strip, native: result.native, browser: result.browser,
      status: result.status, saved: result.saved, metadata: user.recordingMetadata, errors
    }, null, 2));
    passed = true;
    console.log('PASS 12 local AI chapter checks');
  } finally {
    await app.close();
    if (passed) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
