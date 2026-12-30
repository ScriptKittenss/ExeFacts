// Shows how many programs in a folder the rules warn about. Use it to test a rule on normal programs:
//   node tools/try-folder.mjs "C:\Program Files"
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { loadRules } from './rules.mjs';
import { scan } from '../src/scan.js';

if (!process.argv[2]) { console.log('Give me a folder, like: node tools/try-folder.mjs "C:\\Program Files"'); process.exit(1); }
const rules = loadRules(), commandRules = loadRules('commands'), count = {};
for (const name of readdirSync(process.argv[2], { recursive: true })) {
  if (!/\.exe$/i.test(name)) continue;
  try {
    const path = join(process.argv[2], name);
    if (statSync(path).size > 500e6) continue;
    const r = await scan(new Uint8Array(readFileSync(path)), basename(name), rules, undefined, {}, commandRules);
    count[r.answer] = (count[r.answer] || 0) + 1;
    const why = [...(r.blind ? [`${r.blind.why} ${r.blind.by}`.trim()] : []), ...r.found.filter(f => f.rule.level !== 'info').map(f => f.rule.id)];
    if (r.answer !== 'none') console.log(r.answer.padEnd(8), name, '|', why.join(', '));
  } catch (e) { console.log('skipped ', name, '|', e.why || e.message); }
}
console.log(count);
