// The one path that fetches the third-party binaries the Windows build needs. Called by `npm run dist:win`, which both
// the release build and the gate build use, so there is no second recipe that can quietly drift from this one.
import { readFileSync, mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const spec = JSON.parse(readFileSync('build/required-vendor.json', 'utf8'));
const vendor = join(process.cwd(), 'vendor');
mkdirSync(vendor, { recursive: true });

const have = (file, minBytes) => {
  try { return existsSync(file) && statSync(file).size >= minBytes; } catch { return false; }
};

// PresentMon (MIT). Pinned to one release and one SHA-256 rather than "latest": this binary ships inside the installer
// and runs with the user's rights, so it must not change because someone upstream published a new release (or replaced
// one). To move it, change BOTH constants below, after checking the new build still accepts --output_stdout and
// --stop_existing_session (src/engine.js, startPresentMon) and that the download hashes to the new value.
const PRESENTMON_VERSION = '2.6.1';
const PRESENTMON_SHA256 = '809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a';
const target = join(vendor, 'PresentMon.exe');
if (have(target, 200000)) {
  console.log(`vendor: PresentMon.exe already present (${statSync(target).size} bytes)`);
} else if (process.env.ALLOW_NO_PRESENTMON === '1') {
  console.log('vendor: ALLOW_NO_PRESENTMON=1, skipping PresentMon on purpose. Per-game FPS will be missing from this build.');
} else {
  const url = `https://github.com/GameTechDev/PresentMon/releases/download/v${PRESENTMON_VERSION}/PresentMon-${PRESENTMON_VERSION}-x64.exe`;
  console.log(`vendor: downloading PresentMon ${PRESENTMON_VERSION} (MIT) from ${url}`);
  const res = await fetch(url);
  if (!res.ok) { console.error(`vendor: download failed: HTTP ${res.status} from ${url}`); process.exit(1); }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 2).toString('latin1') !== 'MZ') { console.error('vendor: downloaded file is not a Windows executable'); process.exit(1); }
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== PRESENTMON_SHA256) {
    console.error(`vendor: PresentMon.exe hashes to ${got}, expected ${PRESENTMON_SHA256}; refusing to ship it`);
    process.exit(1);
  }
  writeFileSync(target, buf);
  console.log(`vendor: PresentMon.exe ${buf.length} bytes, sha256 ${got} (matches the pin)`);
}

// The assertion runs here, before packaging, and again in assert-vendor, so a caller that skips this script still fails.
let missing = 0;
for (const r of spec.required) {
  if (!have(join(process.cwd(), r.path), r.minBytes)) { console.error(`vendor: REQUIRED FILE MISSING: ${r.path} (${r.why})`); missing++; }
}
if (missing) process.exit(1);
console.log('vendor: every required file is present');
