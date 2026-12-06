// Run before packaging. A build that silently loses a required runtime file passes every test and fails the user, so
// this is a hard failure with the reason, not a warning.
import { readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const spec = JSON.parse(readFileSync('build/required-vendor.json', 'utf8'));
let bad = 0;
for (const r of spec.required) {
  const p = join(process.cwd(), r.path);
  let ok = existsSync(p);
  let detail = '';
  if (ok) {
    const size = statSync(p).size;
    if (size < r.minBytes) { ok = false; detail = `${size} bytes is smaller than ${r.minBytes}`; }
    else if (r.mustBeExe) {
      const head = readFileSync(p).subarray(0, 2).toString('latin1');
      if (head !== 'MZ') { ok = false; detail = `not a Windows executable (starts with ${JSON.stringify(head)})`; }
    }
  } else detail = 'missing';
  console.log(`vendor: ${ok ? 'ok  ' : 'FAIL'} ${r.path}${ok ? '' : ' - ' + detail + ' (' + r.why + ')'}`);
  if (!ok) bad++;
}
if (bad) { console.error(`vendor: ${bad} required file(s) missing; refusing to package`); process.exit(1); }
