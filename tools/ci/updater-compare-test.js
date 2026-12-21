const u = require('../../src/updater.js');
const cases = [
  ['0.8.57','0.8.56',true],['0.8.56','0.8.57',false],['0.8.9','0.8.57',false],
  ['0.8.57','0.8.57',false],['0.9.0','0.8.99',true],['0.8.100','0.8.99',true],
  ['','0.8.57',false],['1.0','0.9.99',true],
];
let bad = 0;
for (const [r,m,want] of cases) {
  const got = u.newer(r,m);
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok?'PASS':'FAIL'} newer(${JSON.stringify(r)},${JSON.stringify(m)}) = ${got} (want ${want})`);
}
console.log(bad ? `FAILED ${bad}` : `PASS ${cases.length} comparisons`);
