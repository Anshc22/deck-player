  // ═══ Export markers as chapters (YouTube / ffmetadata round-trip) ═══
  // Recording markers already save as .markers.json and the chapter editor
  // already writes .txt + ffmetadata — this closes the loop: one click turns
  // the current/last marker set into a YouTube-description chapter list or an
  // ffmpeg chapter file, and applies it to the chapter editor's sidecar.
  function deckMarkerChapters() {
    try {
      const cur = (typeof deckRec !== 'undefined' && deckRec.active && deckRec.markers && deckRec.markers.length)
        ? deckRec.markers
        : ((typeof deckLastMarkers !== 'undefined' && deckLastMarkers.markers) || []);
      return (cur || []).map((m, k) => ({ t: +m.t || 0, title: String(m.label || ('Chapter ' + (k + 1))).slice(0, 80) }));
    } catch (e) { return []; }
  }
  function deckMarkerBaseName() {
    try {
      if (typeof deckLastMarkers !== 'undefined' && deckLastMarkers.file) {
        return String(deckLastMarkers.file).split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('139-markers-export:19', e); }
    return 'markers-' + new Date().toISOString().slice(0, 10);
  }
  async function deckMarkersExport(kind) {
    const list = deckMarkerChapters();
    if (!list.length) { errorLine.textContent = 'No markers to export — press B while recording first.'; return false; }
    const name = deckMarkerBaseName() + '-chapters';
    try {
      if (kind === 'ffmeta') {
        if (typeof chEdToFFmeta !== 'function' || typeof chEdSaveFile !== 'function') return false;
        return await chEdSaveFile(name, '.ffmetadata.txt', chEdToFFmeta(list));
      }
      if (typeof chEdToText !== 'function' || typeof chEdSaveFile !== 'function') return false;
      return await chEdSaveFile(name, '.chapters.txt', chEdToText(list));
    } catch (e) { return false; }
  }
  try {
    const __showMarkersX = deckShowMarkers;
    deckShowMarkers = function() {
      const r = __showMarkersX.apply(this, arguments);
      try {
        const body = document.getElementById('fxModalBody');
        if (body && !body.querySelector('[data-mx]') && deckMarkerChapters().length) {
          const bar = document.createElement('div');
          bar.className = 'row';
          bar.style.gap = '6px';
          bar.innerHTML = '<button type="button" data-mx="yt">Export YouTube chapters (.txt)</button><button type="button" data-mx="ff">Export ffmetadata (.txt)</button>';
          bar.querySelector('[data-mx="yt"]').addEventListener('click', () => deckMarkersExport('yt'));
          bar.querySelector('[data-mx="ff"]').addEventListener('click', () => deckMarkersExport('ffmeta'));
          body.appendChild(bar);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('139-markers-export:50', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('139-markers-export:53', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Markers → YouTube chapter list (.txt)…', run: () => deckMarkersExport('yt'), hay: 'markers export chapters youtube description txt' },
      { label: 'Markers → ffmetadata chapter file…', run: () => deckMarkersExport('ffmeta'), hay: 'markers export ffmetadata ffmpeg chapters' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('139-markers-export:59', e); }
  try {
    Object.assign(window.__deck25, {
      markerChapters: () => deckMarkerChapters(),
      markersExport: (k) => deckMarkersExport(k || 'yt')
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('139-markers-export:65', e); }
