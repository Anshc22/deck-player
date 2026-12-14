'use strict';
// Acknowledged, flushed checkpoints survive an abrupt process exit. Chromium's
// localStorage journal alone can lag behind the state visible to the renderer.
const fs = require('fs'), path = require('path');
function create({ app, ipcMain, getMain, isUIURL, io = fs }) {
  const file = path.join(app.getPath('userData'), 'deck-session.json');
  function trusted(event) {
    const win = getMain();
    return !!(win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && isUIURL(event.senderFrame.url));
  }
  function valid(value) {
    return value && typeof value === 'object' && Array.isArray(value.slots) && value.slots.length <= 16 && Number.isInteger(value.layoutCount) && value.layoutCount >= 1 && value.layoutCount <= 16;
  }
  ipcMain.on('deck-session-read', event => {
    let result = null;
    try { if (trusted(event)) { const value = JSON.parse(io.readFileSync(file,'utf8')); if(valid(value)) result=value; } } catch (_) {}
    event.returnValue = result;
  });
  ipcMain.on('deck-session-save', (event, value) => {
    let result = { ok: false };
    const temporary = file + '.tmp';
    try {
      if (!trusted(event) || !valid(value)) return;
      const raw=JSON.stringify(value);
      if (Buffer.byteLength(raw,'utf8') > 1024*1024) return;
      io.writeFileSync(temporary,raw,{encoding:'utf8',flush:true});
      io.renameSync(temporary,file);
      result={ok:true};
    } catch (_) { try { io.unlinkSync(temporary); } catch (_) {} }
    finally { event.returnValue=result; }
  });
}
module.exports={create};
