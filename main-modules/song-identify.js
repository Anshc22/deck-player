'use strict';

// Free, zero-API-key acoustic song identification using Shazam's landmark
// fingerprinting protocol (16 kHz mono Int16 PCM -> binary signature -> match).

const crypto = require('node:crypto');

const SAMPLE_RATE = 16000;
const FFT_SIZE = 2048;
const STEP_SIZE = 128;
const RING_SIZE = 256;
const HALF_FFT = FFT_SIZE / 2 + 1; // 1025 bins

// Precomputed 2048-point symmetric Hanning window (matches scipy hann(2050)[1:-1]).
const HANNING = new Float64Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  HANNING[i] = 0.5 * (1 - Math.cos((2 * Math.PI * (i + 1)) / (FFT_SIZE + 1)));
}

// Precomputed IEEE CRC-32 table.
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf, start = 0, end = buf.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Precomputed bit-reversal and twiddle factors for 2048-point radix-2 FFT.
const BIT_REV = new Uint16Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  let r = 0, x = i;
  for (let b = 0; b < 11; b++) { r = (r << 1) | (x & 1); x >>= 1; }
  BIT_REV[i] = r;
}
const COS_TABLE = new Float64Array(FFT_SIZE / 2);
const SIN_TABLE = new Float64Array(FFT_SIZE / 2);
for (let i = 0; i < FFT_SIZE / 2; i++) {
  const angle = (-2 * Math.PI * i) / FFT_SIZE;
  COS_TABLE[i] = Math.cos(angle);
  SIN_TABLE[i] = Math.sin(angle);
}

// In-place radix-2 Cooley-Tukey FFT on 2048 real samples; returns 1025 power bins.
function realPowerSpectrum(samples, re, im) {
  for (let i = 0; i < FFT_SIZE; i++) {
    const rev = BIT_REV[i];
    re[rev] = samples[i];
    im[rev] = 0;
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >>> 1;
    const step = FFT_SIZE / size;
    for (let i = 0; i < FFT_SIZE; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const wr = COS_TABLE[k];
        const wi = SIN_TABLE[k];
        const a = i + j;
        const b = a + half;
        const tr = wr * re[b] - wi * im[b];
        const ti = wr * im[b] + wi * re[b];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  const out = new Float64Array(HALF_FFT);
  const scale = 1 / (1 << 17);
  for (let i = 0; i < HALF_FFT; i++) {
    const p = (re[i] * re[i] + im[i] * im[i]) * scale;
    out[i] = p > 1e-10 ? p : 1e-10;
  }
  return out;
}

const FREQ_OFFSETS = [-10, -7, -4, -3, 1, 2, 5, 8];
const TIME_OFFSETS = [-53, -45, 165, 172, 179, 186, 193, 200, 214, 221, 228, 235, 242, 249];

function generateSignature(pcmInt16, sampleRate = SAMPLE_RATE) {
  if (!pcmInt16 || !pcmInt16.length) {
    throw new Error('Empty audio sample');
  }
  // If caller passed non-16kHz PCM, linear-resample to 16 kHz.
  let pcm = pcmInt16;
  if (sampleRate !== SAMPLE_RATE) {
    const ratio = sampleRate / SAMPLE_RATE;
    const outLen = Math.floor(pcmInt16.length / ratio);
    const resampled = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = pcmInt16[idx] || 0;
      const b = pcmInt16[Math.min(idx + 1, pcmInt16.length - 1)] || a;
      resampled[i] = Math.round(a + (b - a) * frac);
    }
    pcm = resampled;
  }

  // Clamp to at most 12 seconds (Shazam works best on 4-12s clips).
  const maxSamples = SAMPLE_RATE * 12;
  if (pcm.length > maxSamples) pcm = pcm.subarray(0, maxSamples);

  const ringInput = new Int16Array(FFT_SIZE);
  let ringPos = 0;

  const fftRing = new Array(RING_SIZE);
  const spreadRing = new Array(RING_SIZE);
  for (let i = 0; i < RING_SIZE; i++) {
    fftRing[i] = new Float64Array(HALF_FFT);
    spreadRing[i] = new Float64Array(HALF_FFT);
  }
  let fftIdx = 0;
  let spreadIdx = 0;
  let numWritten = 0;

  const windowed = new Float64Array(FFT_SIZE);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);

  const bands = [[], [], [], []]; // 0: 250-520, 1: 520-1450, 2: 1450-3500, 3: 3500-5500

  for (let offset = 0; offset + STEP_SIZE <= pcm.length; offset += STEP_SIZE) {
    // Append 128 samples into 2048-sample ring buffer.
    for (let j = 0; j < STEP_SIZE; j++) {
      ringInput[ringPos] = pcm[offset + j];
      ringPos = (ringPos + 1) & (FFT_SIZE - 1);
    }

    // Apply Hanning window starting at oldest sample (ringPos).
    for (let j = 0; j < FFT_SIZE; j++) {
      windowed[j] = ringInput[(ringPos + j) & (FFT_SIZE - 1)] * HANNING[j];
    }

    const power = realPowerSpectrum(windowed, re, im);
    fftRing[fftIdx] = power;
    fftIdx = (fftIdx + 1) & (RING_SIZE - 1);

    // Peak spreading: horizontal + backwards in time.
    const spread = new Float64Array(power);
    for (let j = 0; j < HALF_FFT - 2; j++) {
      const m = Math.max(spread[j], spread[j + 1], spread[j + 2]);
      spread[j] = m;
    }
    spreadRing[spreadIdx] = spread;
    for (const back of [1, 3, 6]) {
      const prevIdx = (spreadIdx - back + RING_SIZE) & (RING_SIZE - 1);
      const prev = spreadRing[prevIdx];
      for (let j = 0; j < HALF_FFT; j++) {
        if (spread[j] > prev[j]) prev[j] = spread[j];
      }
    }
    spreadIdx = (spreadIdx + 1) & (RING_SIZE - 1);
    numWritten++;

    if (numWritten < 46) continue;

    // Peak recognition at frame (numWritten - 46).
    const fft46 = fftRing[(fftIdx - 46 + RING_SIZE) & (RING_SIZE - 1)];
    const sp49 = spreadRing[(spreadIdx - 49 + RING_SIZE) & (RING_SIZE - 1)];
    const fftPass = numWritten - 46;

    for (let bin = 10; bin < 1015; bin++) {
      const val = fft46[bin];
      if (val < 1 / 64 || val < sp49[bin - 1]) continue;

      let maxNeighbor = 0;
      for (let k = 0; k < FREQ_OFFSETS.length; k++) {
        const nv = sp49[bin + FREQ_OFFSETS[k]];
        if (nv > maxNeighbor) maxNeighbor = nv;
      }
      if (val <= maxNeighbor) continue;

      let maxOther = maxNeighbor;
      for (let k = 0; k < TIME_OFFSETS.length; k++) {
        const frame = spreadRing[(spreadIdx + TIME_OFFSETS[k] + RING_SIZE) & (RING_SIZE - 1)];
        const nv = frame[bin - 1];
        if (nv > maxOther) maxOther = nv;
      }
      if (val <= maxOther) continue;

      const mag = Math.log(Math.max(1 / 64, val)) * 1477.3 + 6144;
      const magBefore = Math.log(Math.max(1 / 64, fft46[bin - 1])) * 1477.3 + 6144;
      const magAfter = Math.log(Math.max(1 / 64, fft46[bin + 1])) * 1477.3 + 6144;
      const v1 = mag * 2 - magBefore - magAfter;
      if (v1 <= 0) continue;
      const v2 = ((magAfter - magBefore) * 32) / v1;
      const corrBin = Math.floor(bin * 64 + v2);
      if (corrBin <= 0 || corrBin >= 65536) continue;

      const hz = corrBin * (SAMPLE_RATE / 2 / 1024 / 64);
      let band = -1;
      if (hz >= 250 && hz < 520) band = 0;
      else if (hz >= 520 && hz < 1450) band = 1;
      else if (hz >= 1450 && hz < 3500) band = 2;
      else if (hz >= 3500 && hz <= 5500) band = 3;
      if (band < 0) continue;

      bands[band].push({
        fftPass,
        mag: Math.min(65535, Math.max(0, Math.floor(mag))),
        bin: corrBin
      });
    }
  }

  // Encode per-band peak payloads.
  const bandBuffers = [];
  for (let b = 0; b < 4; b++) {
    const peaks = bands[b];
    if (!peaks.length) continue;
    const chunks = [];
    let lastPass = 0;
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      let delta = p.fftPass - lastPass;
      if (delta >= 255) {
        const hdr = Buffer.allocUnsafe(5);
        hdr.writeUInt8(0xff, 0);
        hdr.writeUInt32LE(p.fftPass, 1);
        chunks.push(hdr);
        delta = 0;
      }
      const rec = Buffer.allocUnsafe(5);
      rec.writeUInt8(Math.max(0, delta), 0);
      rec.writeUInt16LE(p.mag, 1);
      rec.writeUInt16LE(p.bin, 3);
      chunks.push(rec);
      lastPass = p.fftPass;
    }
    const rawBody = Buffer.concat(chunks);
    const pad = (4 - (rawBody.length % 4)) % 4;
    const paddedBody = pad ? Buffer.concat([rawBody, Buffer.alloc(pad)]) : rawBody;

    const tlv = Buffer.allocUnsafe(8);
    tlv.writeUInt32LE(0x60030040 + b, 0);
    tlv.writeUInt32LE(rawBody.length, 4);
    bandBuffers.push(tlv, paddedBody);
  }

  const contents = Buffer.concat(bandBuffers);
  const bodyLength = contents.length + 8;
  const outer = Buffer.allocUnsafe(8);
  outer.writeUInt32LE(0x40000000, 0);
  outer.writeUInt32LE(bodyLength, 4);

  const payload = Buffer.concat([outer, contents]);
  const header = Buffer.alloc(48);
  header.writeUInt32LE(0xcafe2580, 0);
  // CRC-32 written at offset 4 after assembly.
  header.writeUInt32LE(bodyLength, 8);
  header.writeUInt32LE(0x94119c00, 12);
  header.writeUInt32LE((3 << 27) >>> 0, 28); // 3 = 16000 Hz
  header.writeUInt32LE(Math.floor(pcm.length + SAMPLE_RATE * 0.24) >>> 0, 40);
  header.writeUInt32LE(((15 << 19) + 0x40000) >>> 0, 44);

  const full = Buffer.concat([header, payload]);
  full.writeUInt32LE(crc32(full, 8, full.length), 4);

  const sampleMs = Math.round((pcm.length / SAMPLE_RATE) * 1000);
  const peakCount = bands.reduce((s, a) => s + a.length, 0);
  return {
    uri: 'data:audio/vnd.shazam.sig;base64,' + full.toString('base64'),
    sampleMs,
    peakCount
  };
}

function parseShazamResponse(data) {
  if (!data || typeof data !== 'object') return { ok: true, matched: false };
  const track = data.track;
  if (!track || (!track.title && !track.subtitle)) {
    return { ok: true, matched: false };
  }
  const title = String(track.title || '').trim();
  const artist = String(track.subtitle || '').trim();
  const cover = (track.images && (track.images.coverarthq || track.images.coverart || track.images.background)) || '';
  const shazamUrl = String(track.url || '').trim();
  let album = '', year = '';
  if (Array.isArray(track.sections)) {
    for (const sec of track.sections) {
      if (sec && sec.type === 'SONG' && Array.isArray(sec.metadata)) {
        for (const m of sec.metadata) {
          if (m && m.title === 'Album' && m.text) album = String(m.text);
          if (m && m.title === 'Released' && m.text) year = String(m.text);
        }
      }
    }
  }
  const genre = (track.genres && track.genres.primary) ? String(track.genres.primary) : '';
  const q = encodeURIComponent((artist ? artist + ' - ' : '') + title);
  return {
    ok: true,
    matched: true,
    title,
    artist,
    album,
    year,
    genre,
    cover,
    shazamUrl,
    youtubeSearchUrl: 'https://www.youtube.com/results?search_query=' + q,
    spotifySearchUrl: 'https://open.spotify.com/search/' + q
  };
}

async function recognizePcm(pcmInt16, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const sampleRate = Number(opts.sampleRate) || SAMPLE_RATE;
  const sig = generateSignature(pcmInt16, sampleRate);
  if (sig.peakCount < 8) {
    return { ok: true, matched: false, reason: 'silence', peakCount: sig.peakCount, sampleMs: sig.sampleMs };
  }
  const u1 = crypto.randomUUID().toUpperCase();
  const u2 = crypto.randomUUID().toUpperCase();
  const url = `https://amp.shazam.com/discovery/v5/en/US/iphone/-/tag/${u1}/${u2}?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&hubv5minorversion=v5.1&hidelb=true&video=v3`;
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 15000);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Shazam/3685 CFNetwork/1197 Darwin/20.0.0',
        'Accept-Language': 'en-US'
      },
      body: JSON.stringify({
        geolocation: { altitude: 300, latitude: 45, longitude: 2 },
        signature: { samplems: sig.sampleMs, timestamp: Date.now(), uri: sig.uri },
        timestamp: Date.now(),
        timezone: 'America/Chicago'
      }),
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`Shazam HTTP ${res.status}`);
    const data = await res.json();
    const parsed = parseShazamResponse(data);
    parsed.peakCount = sig.peakCount;
    parsed.sampleMs = sig.sampleMs;
    return parsed;
  } finally {
    clearTimeout(to);
  }
}

module.exports = {
  SAMPLE_RATE,
  generateSignature,
  parseShazamResponse,
  recognizePcm
};
