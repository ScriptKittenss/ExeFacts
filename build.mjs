// Puts the rules, code, style and font into one file, index.html, that opens with a double click.
//   node build.mjs              checks every rule and writes index.html
//   node build.mjs --check      only says if a rule is broken or index.html is old
//   node build.mjs --web FILE   writes a copy for a website that sets its own security rules
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadRules } from './tools/rules.mjs';

const at = f => new URL(f, import.meta.url);
const read = f => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n');
const hash = s => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const name = JSON.parse(read('package.json')).displayName; // to rename the page, change it there

let rules, commandRules;
try { rules = loadRules('files'); commandRules = loadRules('commands'); } catch (e) { console.error('Some rules need a fix:' + e.message); process.exit(1); }

const parts = ['vendor/zstd', 'vendor/brotli', 'vendor/tldr', ...['file-types', 'unpack', 'boxes', 'open', 'locks', 'reader', 'scan', 'programs', 'tldr', 'command', 'check-rule', 'example', 'shortcut', 'kinds', 'archive', 'work', 'words'].map(f => 'src/' + f)];
const code = parts.map(f => read(f + '.js'));
code.push(`const RULES = ${JSON.stringify(rules, null, 1)};`, `const COMMAND_RULES = ${JSON.stringify(commandRules, null, 1)};`, '// ==== The page starts here. Everything above also runs in the worker.', read('src/app.js'));
// All files end up in one place, so a name may be used only once
const names = code.join('\n').match(/(?<=^(?:export )?(?:async )?(?:const|let|function\*?|class) )[\w$]+/gm);
const twice = names.filter((n, i) => names.indexOf(n) !== i);
if (twice.length) { console.error('Used twice: ' + twice.join(', ')); process.exit(1); }
const script = '\n' + code.join('\n').replace(/^import .*\n/gm, '').replace(/^export (?=const|let|function|class|async)/gm, '').replaceAll('</script', '<\\/script');
const style = read('src/style.css').replace(/url\((\S+?\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(at('fonts/' + f)).toString('base64')})`);
// The browser itself enforces this line: no connections out, and no code except ours.
const lock = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hash(script)}; style-src ${hash(style)}; font-src data:; img-src data:; connect-src 'none'; worker-src blob:; form-action 'none'; base-uri 'none'">`;
const icon = 'data:image/svg+xml,' + encodeURIComponent(read('icons/icon.svg').trim());
const phone = 'data:image/png;base64,' + readFileSync(at('icons/phone.png')).toString('base64');
const page = csp => read('src/page.html').replace(/\{\{(\w+)\}\}/g, (_, k) => ({ csp, name, icon, phone, style, script })[k]);

const [flag, file] = process.argv.slice(2);
if (flag === '--web') {
  writeFileSync(file, page(''));
} else if (flag === '--check') {
  if (!existsSync(at('index.html')) || read('index.html') !== page(lock)) { console.error('index.html is old. Run: node build.mjs'); process.exit(1); }
  console.log(`${rules.length + commandRules.length} rules are fine and index.html is up to date.`);
} else {
  writeFileSync(at('index.html'), page(lock));
  console.log(`${rules.length + commandRules.length} rules are fine. index.html is ready (${Math.round(page(lock).length / 1024)} KB). Double click it to open.`);
}
