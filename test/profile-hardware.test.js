'use strict';
// A profile can carry the two hardware numbers the card reports back: an exact power limit and a clock range. What this
// test holds is the schema, not the card: watts are rounded to a whole number, a range that is not a range is dropped
// rather than sent to nvidia-smi, and both survive a reload of the profile file.
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const profiles = require('../src/profiles');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-profile-hw-'));
const one = (p) => profiles.upsert(dir, p).find((x) => x.name === p.name);

const ok = one({ name: 'Locked', powerLimitW: '250.4', clockLock: { min: '1200', max: '1800' } });
assert.strictEqual(ok.powerLimitW, 250, 'watts are rounded to a whole number');
assert.deepStrictEqual(ok.clockLock, { min: 1200, max: 1800 });

const inverted = one({ name: 'Inverted', powerLimitW: 200, clockLock: { min: 1800, max: 1200 } });
assert.strictEqual(inverted.clockLock, null, 'a range with min above max is dropped, not sent');
assert.strictEqual(inverted.powerLimitW, 200, 'the rest of the profile is still saved');

const junk = one({ name: 'Junk', powerLimitW: 'abc', clockLock: { min: 0, max: 1800 } });
assert.strictEqual(junk.powerLimitW, null);
assert.strictEqual(junk.clockLock, null);

const none = one({ name: 'None' });
assert.strictEqual(none.powerLimitW, null);
assert.strictEqual(none.clockLock, null);

const reloaded = profiles.load(dir).find((x) => x.id === ok.id);
assert.strictEqual(reloaded.powerLimitW, 250, 'the watts survive a reload');
assert.deepStrictEqual(reloaded.clockLock, { min: 1200, max: 1800 }, 'the lock survives a reload');

console.log('PASS profile hardware: watts rounded, a bad clock range dropped, both survive a reload');
