// The frame cap helper must be IN the package, not merely next to it.
//
// Measured 2026-12-27: REDLINE 0.8.60's published Linux deb carries
//   /opt/REDLINE/resources/{app-update.yml, app.asar, helper-task.ps1, helper-task-remove.ps1, package-type}
// and no native/ directory at all, so resources/native/redline-fpscap.exe - the path src/main.js looks in
// first - was absent. The cause is that native/fpscap/redline-fpscap.exe is a build output that nothing in
// the packaging recipe produced: dist:win ran fetch-vendor, assert-vendor, electron-rebuild and
// electron-builder, and electron-builder silently skips an extraResources entry whose `from` does not exist.
// A missing file that packaging treats as "nothing to copy" is the same shape as a check that cannot fail.
//
// Two modes, because the two questions are different:
//   node build/assert-fpscap.mjs             the helper was built, and it is a Windows executable
//   node build/assert-fpscap.mjs --packaged  the packaged tree carries it at resources/native/redline-fpscap.exe
// The second is a read-back of what electron-builder produced, which is the only claim that matters: the
// first says the input existed, the second says it landed.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
// Two helpers, both of which must be in the package: the program REDLINE runs (redline-fpscap.exe) and the
// library it injects into a game (redline-fpscap-hook.dll). The DLL is the half that holds a per-game cap, so a
// package without it would offer a limiter that can only ever answer "the limiter library is not in this install".
const NAMES = ['redline-fpscap.exe', 'redline-fpscap-hook.dll'];
const packaged = process.argv.includes('--packaged');
const place = (name) => (packaged
  ? join(root, 'dist', 'win-unpacked', 'resources', 'native', name)
  : join(root, 'native', 'fpscap', name));

const refuse = (why) => {
  console.error(`FAIL: ${why}`);
  process.exit(1);
};

let checked = 0;
for (const name of NAMES) {
  const path = place(name);
  const what = packaged
    ? `the packaged tree does not carry ${name} at resources/native/${name}, so the installer would ship a REDLINE whose frame limiter is not the one this build made`
    : `native/fpscap/${name} is not there, so electron-builder would skip the extraResources entry that copies it and the installer would ship without it`;

  if (!existsSync(path)) refuse(`${what}. Build it with: pwsh -NoProfile -ExecutionPolicy Bypass -File native/fpscap/${name.endsWith('.dll') ? 'build-hook.ps1' : 'build.ps1'} -Out ${name}`);

  const size = statSync(path).size;
  const bytes = readFileSync(path);
  // A PE file starts "MZ" and names its PE header at 0x3c. A file that is not one is not a program the driver can
  // be asked anything through, and shipping it would be the same as shipping nothing.
  if (bytes.length < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) refuse(`${path} is not a Windows executable (no MZ header), so whatever is there is not the helper`);
  const peOffset = bytes.readUInt32LE(0x3c);
  if (peOffset + 4 > bytes.length || bytes.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') refuse(`${path} has an MZ header but no PE header, so it is not a program this build can ship`);
  // The helpers are a few tens of kilobytes of code. A 200-byte file with valid headers would pass the checks
  // above and do nothing, so the floor is stated rather than assumed.
  if (size < 4096) refuse(`${path} is ${size} bytes, too small to be the helper - a stub that passes the header checks is not the program`);

  const sha = createHash('sha256').update(bytes).digest('hex');
  console.log(`OK: ${packaged ? 'the package carries' : 'the build produced'} ${name}: ${size} bytes, sha256 ${sha}`);
  checked++;
}
if (checked !== NAMES.length) refuse(`only ${checked} of ${NAMES.length} helpers were checked, so this gate did not measure what it claims`);
