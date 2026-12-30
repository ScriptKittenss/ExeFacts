// Makes vendor/tldr.txt and vendor/tldr.js: one line about each program, from the tldr pages (CC BY 4.0, see vendor/LICENSES.txt).
//   node tools/tldr.mjs              downloads the release below
//   node tools/tldr.mjs tldr.zip     uses a copy that you have. It must be the same release
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
import { openZip } from '../src/boxes.js';
import { Help } from '../src/open.js';

const RELEASE = 'v2.3', SHA256 = '0a5e8774a796ed0a070d412f131406a2543163bb88098589ab6366f511848f13';
const SYSTEMS = { common: '', linux: 'l', osx: 'm', windows: 'w' }; // folder -> the letter in our list
const LONGEST = 160; // letters

// Words that start a line of program code or a sentence far more often than the program with that name
const WORDS = new Set(('import from let const var function func class def in for if case esac select until while then do done else fi elif return readonly local export '
  + 'path step hello lib log flow next container script progress file choose look talk x y n print test expect route init emulate skills').split(' '));
// Windows has its own program with these names, and tldr only knows the one of Linux and Mac
const WINDOWS_TOO = new Set('arp at break calc convert echo hostname lpq lpr nslookup print rcp rename replace reset rexec route rsh shift sort start telnet tftp timeout tree write'.split(' '));

const plain = text => text
  .replace(/\s*\((?:e\.g\.|see|<)[^)]*\)/gi, '').replace(/<(https?:[^>]*)>/g, '').replace(/`([^`]*)`/g, '$1').replace(/<([^>]*)>/g, '$1')
  .replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, '...').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();

/** The first line of a page, cut to what makes sense alone. Gives '' for a line that does not. */
export function firstLine(page) {
  const line = page.split('\n').find(l => l.startsWith('> '))?.slice(2) || '';
  if (/^(more information|see also|note)\b/i.test(line) || /can refer to multiple|may be mistaken|may be an alias|command-line utility is available as/i.test(line)) return '';
  const alias = line.match(/^This command is an alias of (?:[A-Z]\w* )?`([^`]+)`/) || line.match(/^In PowerShell, this command is an alias of `([^`]+)`/);
  if (alias) return `The same as ${plain(alias[1])}.`;
  let text = plain(line);
  if (/<http/.test(line.replace(/\([^)]*\)/g, ''))) return ''; // the sentence needs its link
  if (text.length > LONGEST) text = text.match(/^.{20,}?[.!?](?= [A-Z])/)?.[0] || '';
  if (!text || text.length > LONGEST || /\bsafe(ly|r)?\b/i.test(text)) return ''; // this page never says that something is safe
  return /[.!?]$/.test(text) ? text : text + '.';
}

async function main() {
  let bytes;
  if (process.argv[2]) bytes = readFileSync(process.argv[2]);
  else bytes = Buffer.from(await (await fetch(`https://github.com/tldr-pages/tldr/releases/download/${RELEASE}/tldr.zip`)).arrayBuffer());
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sum !== SHA256) throw new Error(`This is not release ${RELEASE}: ${sum}`);
  const { files } = await openZip(new Uint8Array(bytes), 0, new Help({ out: 2 ** 30, ms: 600000 }));
  const list = new Map(), two = new Set(); // name + system -> text
  for (const f of files) {
    const [, folder] = f.name.match(/^pages\/(common|linux|osx|windows)\/[^/]+\.md$/) || [];
    if (!folder) continue;
    const page = new TextDecoder().decode(f.bytes), name = page.match(/^# (.+)/)?.[1].trim().toLowerCase(), text = firstLine(page);
    if (!name || !/^[a-z0-9][\w.+-]+$/.test(name) || WORDS.has(name)) continue; // also leaves out pages about one part of a program, like "git add"
    const key = `${name}\t${SYSTEMS[folder] || (WINDOWS_TOO.has(name) ? 'u' : '')}`;
    if (list.has(key) && list.get(key) !== text) two.add(key); // two programs with one name
    list.set(key, text);
  }
  for (const key of two) list.delete(key);
  // "The same as gdu." says little, so add what that is
  for (const [key, text] of list) {
    const [, other] = text.match(/^The same as ([\w.+-]+)\.$/) || [], more = other && ['', 'l', 'm', 'w', 'u'].map(s => list.get(`${other.toLowerCase()}\t${s}`)).find(t => t && !t.startsWith('The same as'));
    if (more && more.length + text.length < LONGEST) list.set(key, `${text} ${more}`);
  }
  // A page for one system only matters when it says something else than the common one
  for (const [key, text] of [...list]) { const [name, system] = key.split('\t'); if (!text || system && system !== 'u' && list.get(`${name}\t`) === text) list.delete(key); }
  const lines = [...list].map(([key, text]) => `${key}\t${text}`).sort((a, b) => a < b ? -1 : 1), all = lines.join('\n') + '\n';
  const packed = brotliCompressSync(all, { params: { [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT, [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22 } });
  writeFileSync(new URL('../vendor/tldr.txt', import.meta.url), all);
  writeFileSync(new URL('../vendor/tldr.js', import.meta.url), `// The list in tldr.txt, packed with Brotli. From the tldr pages ${RELEASE} by the tldr-pages contributors, https://github.com/tldr-pages/tldr\n`
    + `// Licence: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/ Changed: only the first line of each page, shortened. Made by tools/tldr.mjs\nexport const TLDR_PACKED = '${packed.toString('base64')}';\n`);
  console.log(`${lines.length} lines, ${all.length} bytes, ${packed.length} packed`);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) await main();
