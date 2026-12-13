'use strict';
// The IPC guard is the line between the page and everything the app can do to the machine. It is asserted here
// against the real wrapper in src/main.js, not against a copy of the rule.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { isTrustedMainFrame } = require('../src/ipc-security');
const mainFrame = { url: 'file:///app/src/ui/index.html' };
const mainContents = { mainFrame, getURL: () => mainFrame.url };
const trusted = { sender: mainContents, senderFrame: mainFrame };
assert.strictEqual(isTrustedMainFrame(trusted, mainFrame.url, mainContents), true);
assert.strictEqual(isTrustedMainFrame(trusted, undefined, mainContents), true, 'the window reports its own URL when none is passed');
assert.strictEqual(isTrustedMainFrame({ sender: mainContents, senderFrame: { url: mainFrame.url } }, mainFrame.url, mainContents), false, 'subframes are rejected');
assert.strictEqual(isTrustedMainFrame({ sender: {}, senderFrame: mainFrame }, mainFrame.url, mainContents), false, 'other webContents are rejected');
assert.strictEqual(isTrustedMainFrame({ sender: mainContents, senderFrame: { url: 'file:///app/src/ui/overlay.html' } }, mainFrame.url, mainContents), false, 'the overlay page is rejected');
assert.strictEqual(isTrustedMainFrame({ sender: mainContents }, mainFrame.url, mainContents), false, 'a missing frame is rejected');
assert.strictEqual(isTrustedMainFrame(null, mainFrame.url, mainContents), false);
assert.strictEqual(isTrustedMainFrame(trusted, 'file:///other.html', mainContents), false, 'a different document is rejected');
const withHash = { sender: mainContents, senderFrame: { url: mainFrame.url + '#insights' } };
assert.strictEqual(isTrustedMainFrame(withHash, mainFrame.url, mainContents), false, 'the frame must be the main frame, not a copy of its url');
const source = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
assert.strictEqual((source.match(/ipcMain\.handle\(/g) || []).length, 1, 'every IPC registration goes through the guarded wrapper');
assert.match(source, /isTrustedMainFrame\(e, win\.webContents\.getURL\(\), win\.webContents\)/, 'the wrapper asks the frame question, not only the webContents question');
assert.ok((source.match(/handle\('/g) || []).length >= 30, 'the privileged handlers use the guarded wrapper');
// Hardware-changing paths must ask before they act.
for (const ch of ["'gpu-power'", "'gpu-reset'", "'gpu-lock'", "'profile-apply'", "'preset'"]) {
  assert.ok(source.includes('handle(' + ch), 'handler present: ' + ch);
}
assert.match(source, /confirmHardwareChanges/, 'the confirmation exists');
assert.match(source, /applyProfile\(pid, \{ hardware: false \}\)/, 'a game starting never changes the power plan or the GPU');
console.log('PASS IPC security: one guarded wrapper, main-frame identity, and hardware changes confirmed');
