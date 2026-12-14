'use strict';

// Alternate profiles and temporary package checks must not replace the
// user's persistent Start-menu targets or deck:// protocol registration.
function canRegister(app, executable) {
  if (!app.isPackaged || !executable || app.commandLine.hasSwitch('user-data-dir')) return false;
  return !/(^|[\\/])\.staging([\\/]|$)/i.test(executable);
}

module.exports = { canRegister };
