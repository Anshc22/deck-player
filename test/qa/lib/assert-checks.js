'use strict';
// Records every assertion a QA suite runs so a packaged-release driver can
// aggregate real per-check results instead of trusting one "passed" number.
// Require this before the suite's first assertion: it patches the shared
// node:assert/strict object the suites already hold.
const assert = require('node:assert/strict');
const checks = [];
const messageIndex = {
  ok: 1,
  equal: 2,
  strictEqual: 2,
  notEqual: 2,
  deepEqual: 2,
  notDeepEqual: 2,
  match: 2,
  doesNotMatch: 2,
  throws: 2,
  doesNotThrow: 2,
  fail: 0
};
for (const name of Object.keys(messageIndex)) {
  const original = assert[name];
  if (typeof original !== 'function') continue;
  assert[name] = function (...args) {
    const message = args[messageIndex[name]];
    const label = name + (typeof message === 'string' && message ? ' — ' + message.slice(0, 160) : '');
    try {
      const result = original.apply(this, args);
      checks.push({ name: label, ok: true });
      return result;
    } catch (error) {
      checks.push({ name: label, ok: false });
      throw error;
    }
  };
}
module.exports = { checks };
