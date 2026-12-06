// The one path that fetches the third-party binaries the Windows build needs. Called by `npm run dist:win`, which both
// the release build and the gate build use, so there is no second recipe that can quietly drift from this one.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, statSync, createHash } from 'node:fs';
import { join } from 'node:path';

const REQUIRED = JSON.parse(execFileSync(process.execPath, ['-e',
  'process.stdout.write(require("fs").readFileSync("build/required-vendor.json","utf8"))']).toString());
const vendor = join(process.cwd(), 'vendor');
mkdirSync(vendor, { recursive: true });

function have(file, minBytes) {
  try { return existsSync(file) && statSync(file).size >= minBytes; } catch { return false; }
}

// PresentMon (MIT). Its release asset name changes between releases, so it is looked up rather than hard-coded.
const target = join(vendor, 'PresentMon.exe');
if (have(target, 200000)) {
  console.log(`vendor: PresentMon.exe already present (${statSync(target).size} bytes)`);
} else if (process.env.ALLOW_NO_PRESENTMON === '1') {
  console.log('vendor: ALLOW_NO_PRESENTMON=1, skipping PresentMon on purpose. Per-game FPS will be missing from this build.');
} else {
  console.log('vendor: downloading PresentMon (MIT) from its own releases');
  const args = ['api', 'repos/GameTechDev/PresentMon/releases/latest', '--jq', '.assets[].browser_download_url'];
  let urls = '';
  try { urls = execFileSync('gh', args, { encoding: 'utf8', env: process.env }); }
  catch (e) { console.error('vendor: gh api failed: ' + ((e && e.message) || e)); process.exit(1); }
  const url = urls.split('\n').map((s) => s.trim()).filter((s) => /PresentMon-.*x64\.exe$/i.test(s))[0];
  if (!url) { console.error('vendor: no PresentMon x64 asset found in the latest release'); process.exit(1); }
  const res = await fetch(url);
  if (!res.ok) { console.error(`vendor: download failed: HTTP ${res.status}`); process.exit(1); }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 2).toString('latin1') !== 'MZ') { console.error('vendor: downloaded file is not a Windows executable'); process.exit(1); }
  writeFileSync(target, buf);
  console.log(`vendor: PresentMon.exe ${buf.length} bytes from ${url}`);
  console.log('vendor: sha256 ' + createHash('sha256').update(buf).digest('hex'));
}

// The assertion runs here, before packaging, and again in assert-vendor so a caller that skips this script still fails.
for (const r of REQUIRED.required) {
  if (!have(join(process.cwd(), r.path), r.minBytes)) {
    console.error(`vendor: REQUIRED FILE MISSING: ${r.path} (${r.why})`);
    process.exit(1);
  }
}
console.log('vendor: every required file is present');
