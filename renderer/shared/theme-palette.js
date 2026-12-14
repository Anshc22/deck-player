(function(root) {
  'use strict';
  const fields = { bg: '--bg', bgRaised: '--bg-raised', bgInset: '--bg-inset', line: '--line', text: '--text',
    textDim: '--text-dim', textFaint: '--text-faint', tally: '--tally', focus: '--focus', focusInk: '--focus-ink',
    tallyInk: '--tally-ink', good: '--good', info: '--info', danger: '--danger', warning: '--warning', onAccent: '--on-accent', onTally: '--on-tally' };
  const adjusted = ['text', 'textDim', 'textFaint', 'focusInk', 'tallyInk', 'good', 'info', 'danger', 'warning', 'onAccent', 'onTally'];
  const fallback = { good: '#7fd1a6', info: '#70bdff', danger: '#ff7b72', warning: '#e3b341', onAccent: '#1a0d08', onTally: '#1a0d08' };
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const probe = document.createElement('span'); probe.style.setProperty('display', 'none', 'important');
  function channels(value) {
    probe.style.setProperty('color', value, 'important');
    document.documentElement.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }
  const hex = color => '#' + color.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
  const luminance = color => color.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
  function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  function readable(color, surfaces, minimum) {
    const pass = value => surfaces.every(bg => contrast(value, bg) >= minimum);
    if (pass(color)) return color;
    const end = surfaces.reduce((n, bg) => n + luminance(bg), 0) / surfaces.length > .3 ? 0 : 255;
    for (let step = 1; step <= 100; step++) {
      const value = color.map(v => Math.round(v + (end - v) * step / 100));
      if (pass(value)) return value;
    }
    return [end, end, end];
  }
  function read() {
    const style = getComputedStyle(document.documentElement), palette = {};
    for (const [name, field] of Object.entries(fields)) {
      const value = style.getPropertyValue(field).trim() || fallback[name];
      if (value) palette[name] = hex(channels(value));
    }
    return palette;
  }
  function reset() { for (const field of Object.values(fields)) document.documentElement.style.removeProperty(field); }
  function ensureReadable() {
    for (const name of adjusted) document.documentElement.style.removeProperty(fields[name]);
    const palette = read();
    const surfaces = [palette.bg, palette.bgRaised, palette.bgInset].map(channels);
    const tint = (color, bg) => color.map((v, i) => v * .15 + bg[i] * .85);
    const focus = channels(palette.focus), tally = channels(palette.tally);
    const textSurfaces = surfaces.concat(surfaces.map(bg => tint(focus, bg)));
    for (const name of ['text', 'textDim', 'textFaint']) palette[name] = hex(readable(channels(palette[name]), textSurfaces, 4.6));
    palette.focusInk = hex(readable(focus, textSurfaces, 4.6));
    palette.tallyInk = hex(readable(tally, surfaces.concat(surfaces.map(bg => tint(tally, bg))), 4.6));
    for (const name of ['good', 'info', 'danger', 'warning']) {
      const color = channels(palette[name]);
      palette[name] = hex(readable(color, surfaces.concat(surfaces.map(bg => tint(color, bg))), 4.6));
    }
    const ink = fill => contrast([0, 0, 0], fill) >= contrast([255, 255, 255], fill) ? '#000000' : '#ffffff';
    palette.onAccent = ink(focus); palette.onTally = ink(tally);
    for (const name of adjusted) document.documentElement.style.setProperty(fields[name], palette[name]);
    return palette;
  }
  function apply(palette, aliases) {
    if (!palette || typeof palette !== 'object') return;
    for (const [name, value] of Object.entries(palette)) {
      const field = aliases && aliases[name] || fields[name];
      if (field && /^#[0-9a-f]{6}$/i.test(value)) document.documentElement.style.setProperty(field, value);
    }
  }
  root.DeckThemePalette = { read, reset, ensureReadable, apply, fields };
})(window);
