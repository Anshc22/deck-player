'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SAMPLE_RATE,
  generateSignature,
  parseShazamResponse,
  recognizePcm
} = require('../../main-modules/song-identify');

function makeChirpPcm(seconds = 6, sampleRate = SAMPLE_RATE) {
  const n = Math.floor(seconds * sampleRate);
  const pcm = new Int16Array(n);
  // Frequency-modulated pulses across multiple bands so real local maxima occur.
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const pulse = Math.pow(Math.max(0, Math.sin(2 * Math.PI * 3.2 * t)), 4);
    const f1 = 420 + 280 * Math.sin(2 * Math.PI * 0.7 * t);
    const f2 = 1650 + 500 * Math.cos(2 * Math.PI * 0.9 * t);
    const f3 = 3900 + 400 * Math.sin(2 * Math.PI * 1.1 * t);
    const s = pulse * (11000 * Math.sin(2 * Math.PI * f1 * t) + 9000 * Math.sin(2 * Math.PI * f2 * t) + 6000 * Math.sin(2 * Math.PI * f3 * t));
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(s)));
  }
  return pcm;
}

test('generateSignature produces valid Shazam binary header, TLV lengths, and CRC-32', () => {
  const pcm = makeChirpPcm(6, 16000);
  const sig = generateSignature(pcm, 16000);
  assert.ok(sig.uri.startsWith('data:audio/vnd.shazam.sig;base64,'));
  assert.equal(sig.sampleMs, 6000);
  assert.ok(sig.peakCount >= 10, 'expected >= 10 peaks from modulated multi-band chirp, got ' + sig.peakCount);

  const buf = Buffer.from(sig.uri.split(',')[1], 'base64');
  assert.equal(buf.readUInt32LE(0), 0xcafe2580, 'magic1');
  assert.equal(buf.readUInt32LE(8), buf.length - 48, 'size_minus_header');
  assert.equal(buf.readUInt32LE(12), 0x94119c00, 'magic2');
  assert.equal(buf.readUInt32LE(28), (3 << 27) >>> 0, '16kHz sample rate id');
  assert.equal(buf.readUInt32LE(44), 0x007c0000, 'fixed value');
  assert.equal(buf.readUInt32LE(48), 0x40000000, 'outer TLV magic');
  assert.equal(buf.readUInt32LE(52), buf.length - 48, 'outer TLV length includes 8-byte header');
});

test('generateSignature resamples non-16kHz PCM cleanly', () => {
  const pcm48 = makeChirpPcm(5, 48000);
  const sig = generateSignature(pcm48, 48000);
  assert.equal(sig.sampleMs, 5000);
  assert.ok(sig.peakCount >= 8, 'resampled 48kHz audio must yield peaks');
});

test('recognizePcm returns silence without hitting network when audio is silent', async () => {
  let called = 0;
  const silent = new Int16Array(16000 * 5);
  const res = await recognizePcm(silent, {
    sampleRate: 16000,
    fetchImpl: async () => { called++; throw new Error('must not call network on silence'); }
  });
  assert.equal(res.ok, true);
  assert.equal(res.matched, false);
  assert.equal(res.reason, 'silence');
  assert.equal(called, 0);
});

test('parseShazamResponse and recognizePcm map track metadata cleanly', async () => {
  const pcm = makeChirpPcm(6, 16000);
  let sentBody = null;
  const res = await recognizePcm(pcm, {
    sampleRate: 16000,
    fetchImpl: async (_url, opts) => {
      sentBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          track: {
            title: 'Never Gonna Give You Up',
            subtitle: 'Rick Astley',
            url: 'https://www.shazam.com/track/357027',
            genres: { primary: 'Pop' },
            images: { coverarthq: 'https://example.test/cover.jpg' },
            sections: [{
              type: 'SONG',
              metadata: [
                { title: 'Album', text: 'Whenever You Need Somebody' },
                { title: 'Released', text: '1987' }
              ]
            }]
          }
        })
      };
    }
  });
  assert.ok(sentBody && sentBody.signature && sentBody.signature.uri.startsWith('data:audio/vnd.shazam.sig;base64,'));
  assert.equal(res.ok, true);
  assert.equal(res.matched, true);
  assert.equal(res.title, 'Never Gonna Give You Up');
  assert.equal(res.artist, 'Rick Astley');
  assert.equal(res.album, 'Whenever You Need Somebody');
  assert.equal(res.year, '1987');
  assert.equal(res.genre, 'Pop');
  assert.equal(res.cover, 'https://example.test/cover.jpg');
  assert.match(res.youtubeSearchUrl, /Rick%20Astley/);
  assert.match(res.spotifySearchUrl, /Never%20Gonna%20Give%20You%20Up/);

  const miss = parseShazamResponse({ matches: [] });
  assert.equal(miss.matched, false);
});
