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

/* THE EXPORTS ARE READ OUT OF THE BINARY, NOT ASSUMED. A DLL that is a valid PE, is the right size and carries the
   right name can still export nothing this product calls - a source that lost its dllexport, a build that compiled
   an empty translation unit, or a stub. Until 2026-12-29 this file checked the header, the size and the name, and
   none of those says the program can be asked anything.

   And a FIXED DIGEST IS NOT A GATE HERE. Measured 2026-12-29: the same source built with the repo's own
   limiter/build-mingw.sh is byte-identical run to run and directory to directory, but the DLL's own output FILENAME
   is embedded, so a build under another name hashes differently. A gate that demands one digest is therefore a gate
   that asks whether you have the machine that made the original, not whether the build is right. The digest is
   RECORDED (printed here, written into the release body) so a person can compare what they downloaded with what we
   say we built; what is GATED is that the binary builds, is a PE, and exports what the hook must export. */
const REQUIRED_EXPORTS = { 'redline-fpscap-hook.dll': ['redline_fpscap_version'] };

function peExports(bytes) {
  if (bytes.length < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) return null;
  const pe = bytes.readUInt32LE(0x3c);
  if (pe + 24 > bytes.length || bytes.toString('ascii', pe, pe + 4) !== 'PE\0\0') return null;
  const magic = bytes.readUInt16LE(pe + 24);
  const opt = pe + 24;
  const dd = opt + (magic === 0x20b ? 112 : 96);
  const expRva = bytes.readUInt32LE(dd);
  if (!expRva) return [];
  const nsec = bytes.readUInt16LE(pe + 6);
  const secOff = opt + bytes.readUInt16LE(pe + 20);
  const secs = [];
  for (let i = 0; i < nsec; i += 1) {
    const b = secOff + i * 40;
    const vsize = bytes.readUInt32LE(b + 8);
    const vaddr = bytes.readUInt32LE(b + 12);
    const rsize = bytes.readUInt32LE(b + 16);
    const raddr = bytes.readUInt32LE(b + 20);
    secs.push({ vaddr, span: Math.max(vsize, rsize), raddr });
  }
  const r2o = (rva) => {
    const s = secs.find((x) => rva >= x.vaddr && rva < x.vaddr + x.span);
    return s ? s.raddr + (rva - s.vaddr) : null;
  };
  const eo = r2o(expRva);
  if (eo === null || eo + 40 > bytes.length) return null;
  const nnames = bytes.readUInt32LE(eo + 24);
  const namesRva = bytes.readUInt32LE(eo + 32);
  const no = r2o(namesRva);
  if (no === null) return null;
  const out = [];
  for (let i = 0; i < nnames; i += 1) {
    const nr = bytes.readUInt32LE(no + i * 4);
    const o = r2o(nr);
    if (o === null || o >= bytes.length) continue;
    const end = bytes.indexOf(0, o);
    if (end > o) out.push(bytes.toString('ascii', o, end));
  }
  return out;
}

const refuse = (why) => {
  console.error(`FAIL: ${why}`);
  process.exit(1);
};

/* THE FIXTURE THAT MAKES THE EXPORT CHECK ABLE TO SAY NO. A check nobody has seen fail is a check that has never
   been seen working, so this doctors the built DLL - renaming its exported symbol in place, which is exactly what a
   source that lost its dllexport produces - and requires the same code path to refuse it. Run with --self-test. */
if (process.argv.includes('--self-test')) {
  const dllPath = join(root, 'native', 'fpscap', 'redline-fpscap-hook.dll');
  if (!existsSync(dllPath)) {
    console.error('COULD-NOT-RUN: no built hook to doctor, so the export check has not been seen failing. Build it first.');
    process.exit(3);
  }
  const real = readFileSync(dllPath);
  const wanted = REQUIRED_EXPORTS['redline-fpscap-hook.dll'][0];
  const at = real.indexOf(Buffer.from(wanted + '\0', 'ascii'));
  if (at < 0) {
    console.error(`FAIL: the built hook does not carry the export name ${wanted} as a string, so this fixture cannot doctor it - and the export check would have refused the real file too.`);
    process.exit(1);
  }
  const doctored = Buffer.from(real);
  doctored.write('redline_xpscap_version'.padEnd(wanted.length, 'x'), at, 'ascii');
  const have = peExports(doctored);
  const refused = !have || !have.includes(wanted);
  if (!refused) {
    console.error(`FAIL: with the export renamed the check still read ${(have || []).join(', ') || 'nothing'} as containing ${wanted}, so the check cannot fail and proves nothing.`);
    process.exit(1);
  }
  console.log(`PASS: the export check refuses a hook whose ${wanted} export is renamed - it read ${(have || []).join(', ') || 'nothing'} and the required symbol was absent`);
  /* The other half of a fixture: the same code path must ACCEPT the real file, or "it refuses the broken one" is
     satisfied by a check that refuses everything. */
  const realExports = peExports(real);
  if (!realExports || !realExports.includes(wanted)) {
    console.error(`FAIL: the export check refuses the real hook too - it read ${(realExports || []).join(', ') || 'nothing'}, so a refusal says nothing about the doctored copy.`);
    process.exit(1);
  }
  console.log(`PASS: and it accepts the real hook, which exports ${realExports.join(', ')}`);
  process.exit(0);
}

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

  const need = REQUIRED_EXPORTS[name];
  if (need) {
    const have = peExports(bytes);
    if (have === null) refuse(`${path} is not a PE this check can read an export table from, so nothing here says the hook can be called`);
    const missing = need.filter((e) => !have.includes(e));
    if (missing.length) refuse(`${path} exports ${have.length ? have.join(', ') : 'nothing'}, and the hook must export ${missing.join(', ')} - a library that exports nothing the product calls is a library that answers nothing`);
    console.log(`     exports read from the binary: ${have.join(', ')}`);
  }

  const sha = createHash('sha256').update(bytes).digest('hex');
  console.log(`OK: ${packaged ? 'the package carries' : 'the build produced'} ${name}: ${size} bytes, sha256 ${sha}`);
  console.log(`     RECORDED, not gated: this digest is what the release body carries, so a person can compare what they downloaded with what this build made. It is not a gate because the same source built under another output name hashes differently (measured 2026-12-29).`);
  checked++;
}

if (checked !== NAMES.length) refuse(`only ${checked} of ${NAMES.length} helpers were checked, so this gate did not measure what it claims`);
