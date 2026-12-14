'use strict';
// Lazy-loaded Scrobble settings & history modal (Trakt, MyAnimeList, Letterboxd CSV).
window.DeckLazy && window.DeckLazy.register('scrobble-ui', function (ctx) {
  async function open() {
    if (!window.deck || !window.deck.scrobbleGetConfig) return null;
    const [cfg, histRes] = await Promise.all([
      window.deck.scrobbleGetConfig(),
      window.deck.scrobbleHistory()
    ]);
    const hist = (histRes && histRes.history) || [];
    const queued = (histRes && histRes.queued) || 0;
    const esc = ctx.escHtml || (s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const body =
      '<h2>Episode & film scrobbling</h2>' +
      '<p class="hint">Automatically mark watched local episodes and films on Trakt, MyAnimeList, and Letterboxd (official diary CSV export) when playback reaches your threshold.</p>' +
      '<label class="mp-t"><input type="checkbox" id="scrEnabled"' + (cfg.enabled ? ' checked' : '') + '> Enable automatic scrobbling for local files</label>' +
      '<div class="row" style="margin:8px 0"><label for="scrMinPct">Mark watched at (%)</label><input type="number" id="scrMinPct" min="50" max="100" value="' + esc(cfg.minPercent || 85) + '" style="width:72px"></div>' +
      '<fieldset style="border:1px solid var(--line);border-radius:8px;padding:10px;margin:8px 0"><legend>Trakt</legend>' +
        '<label class="mp-t"><input type="checkbox" id="scrTraktOn"' + (cfg.trakt?.enabled ? ' checked' : '') + '> Scrobble episodes & films to Trakt</label>' +
        '<div class="row"><label for="scrTraktCid">Client ID</label><input type="text" id="scrTraktCid" autocomplete="off" value="' + esc(cfg.trakt?.clientId || '') + '"></div>' +
        '<div class="row"><label for="scrTraktTok">OAuth Access Token</label><input type="password" id="scrTraktTok" autocomplete="off" value="' + esc(cfg.trakt?.accessToken || '') + '"></div>' +
      '</fieldset>' +
      '<fieldset style="border:1px solid var(--line);border-radius:8px;padding:10px;margin:8px 0"><legend>MyAnimeList</legend>' +
        '<label class="mp-t"><input type="checkbox" id="scrMalOn"' + (cfg.mal?.enabled ? ' checked' : '') + '> Update watched episodes on MyAnimeList</label>' +
        '<div class="row"><label for="scrMalTok">OAuth Access Token</label><input type="password" id="scrMalTok" autocomplete="off" value="' + esc(cfg.mal?.accessToken || '') + '"></div>' +
      '</fieldset>' +
      '<fieldset style="border:1px solid var(--line);border-radius:8px;padding:10px;margin:8px 0"><legend>Letterboxd</legend>' +
        '<label class="mp-t"><input type="checkbox" id="scrLbOn"' + (cfg.letterboxd?.enabled ? ' checked' : '') + '> Record local films for Letterboxd diary CSV export</label>' +
        '<div class="row" style="margin-top:6px"><button type="button" class="pin-btn" id="scrLbExport">Export Letterboxd CSV…</button><span id="scrLbMsg" class="hint" style="margin-left:8px"></span></div>' +
      '</fieldset>' +
      '<div class="row" style="margin:8px 0;gap:6px;display:flex;align-items:center">' +
        '<input type="text" id="scrTestInput" placeholder="Test filename, e.g. Frieren S01E08.mkv" style="flex:1">' +
        '<button type="button" class="pin-btn" id="scrTestBtn">Parse</button>' +
      '</div>' +
      '<div id="scrTestOut" class="hint" style="min-height:18px"></div>' +
      '<div class="hint" id="scrStats" style="margin-top:8px">History: <b>' + hist.length + '</b> · Queued offline: <b>' + queued + '</b>' +
        (queued ? ' <button type="button" class="pin-btn" id="scrRetryBtn" style="margin-left:6px">Retry queue</button>' : '') +
      '</div>' +
      '<div id="scrHistList" style="max-height:130px;overflow:auto;margin-top:6px;font-size:12px">' +
        (hist.length ? hist.slice(0, 20).map(h => '<div>[' + esc(h.service) + '] <b>' + esc(h.display) + '</b> · ' + esc(new Date(h.at).toLocaleString()) + '</div>').join('') : '<div class="hint">No scrobbles recorded yet.</div>') +
      '</div>' +
      '<div class="actions"><span id="scrMsg" class="hint" role="status"></span><button type="button" id="scrClose">Close</button><button type="button" class="primary" id="scrSave">Save</button></div>';

    const bd = ctx.msModal('scrobbleModal', body, 'ms-modal');
    const $ = s => bd.querySelector(s);
    const say = t => { const el = $('#scrMsg'); if (el) el.textContent = t || ''; };

    function renderHistory(hList, qCount) {
      const statsEl = $('#scrStats');
      if (statsEl) {
        statsEl.innerHTML = 'History: <b>' + hList.length + '</b> · Queued offline: <b>' + qCount + '</b>' +
          (qCount ? ' <button type="button" class="pin-btn" id="scrRetryBtn" style="margin-left:6px">Retry queue</button>' : '');
      }
      const listEl = $('#scrHistList');
      if (listEl) {
        listEl.innerHTML = hList.length
          ? hList.slice(0, 20).map(h => '<div>[' + esc(h.service) + (h.status && h.status !== 'ok' ? ' · ' + esc(h.status) : '') + '] <b>' + esc(h.display) + '</b>' + (h.error ? ' (' + esc(h.error) + ')' : '') + ' · ' + esc(new Date(h.at).toLocaleString()) + '</div>').join('')
          : '<div class="hint">No scrobbles recorded yet.</div>';
      }
      bindRetryBtn();
    }

    function bindRetryBtn() {
      $('#scrRetryBtn')?.addEventListener('click', async () => {
        try {
          say('Retrying offline queue…');
          const r = await window.deck.scrobbleRetryQueue();
          const errNote = r && Array.isArray(r.errors) && r.errors.length ? ' · ' + r.errors[0] : '';
          say(`Retried ${r?.retried || 0}, succeeded ${r?.succeeded || 0}, remaining ${r?.remaining || 0}.${errNote}`);
          const fresh = await window.deck.scrobbleHistory();
          renderHistory((fresh && fresh.history) || [], (fresh && fresh.queued) || 0);
        } catch (e) {
          say('Retry failed: ' + String((e && e.message) || e).slice(0, 80));
        }
      });
    }
    bindRetryBtn();

    $('#scrTestBtn')?.addEventListener('click', async () => {
      try {
        const val = $('#scrTestInput')?.value || '';
        const parsed = await window.deck.scrobbleParse({ url: val, title: val });
        $('#scrTestOut').textContent = parsed ? `${parsed.kind}: ${parsed.display} (${parsed.key})` : 'Could not parse media title.';
      } catch (e) {
        $('#scrTestOut').textContent = 'Parse failed: ' + String((e && e.message) || e).slice(0, 80);
      }
    });
    $('#scrLbExport')?.addEventListener('click', async () => {
      try {
        const r = await window.deck.scrobbleExportLetterboxdCsv({ save: true });
        $('#scrLbMsg').textContent = r && r.ok ? 'Saved to ' + r.path : (r && r.canceled ? 'Canceled.' : 'Export failed.');
      } catch (e) {
        $('#scrLbMsg').textContent = 'Export failed: ' + String((e && e.message) || e).slice(0, 80);
      }
    });
    $('#scrSave')?.addEventListener('click', async () => {
      try {
        await window.deck.scrobbleSetConfig({
          enabled: !!$('#scrEnabled')?.checked,
          minPercent: parseInt($('#scrMinPct')?.value || '85', 10) || 85,
          trakt: { enabled: !!$('#scrTraktOn')?.checked, clientId: $('#scrTraktCid')?.value || '', accessToken: $('#scrTraktTok')?.value || '' },
          mal: { enabled: !!$('#scrMalOn')?.checked, accessToken: $('#scrMalTok')?.value || '' },
          letterboxd: { enabled: !!$('#scrLbOn')?.checked }
        });
        say('Saved.');
        setTimeout(() => bd.remove(), 250);
      } catch (e) {
        say('Save failed: ' + String((e && e.message) || e).slice(0, 80));
      }
    });
    $('#scrClose')?.addEventListener('click', () => bd.remove());
    return bd;
  }
  return { open };
});
