'use strict';
const { Notification } = require('electron');

// Keep OS construction behind one boundary. Tests replace this factory:
// even constructing a Windows Notification can register a launch shortcut.
exports.create = options => new Notification(options);
