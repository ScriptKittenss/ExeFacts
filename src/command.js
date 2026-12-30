// Reads a pasted command, opens the parts that are written in code, and explains it piece by piece.
// Nothing here ever runs the command.
import { commandName, lastPart } from './file-types.js';
import { OPTIONS, PHRASES, PROGRAMS, STARTERS } from './programs.js';
import { systemOf, whatFor } from './tldr.js';

export const KNOWN = new Map(Object.entries(PROGRAMS).flatMap(([names, says]) => names.split(' ').map(n => [n, says])));
const SHELLS = /^(powershell|pwsh|cmd|bash|sh|zsh|dash|sudo|doas|start|conhost|env|nohup|time|xargs|su|gsudo|iex|invoke-expression|eval|exec|foreach-object|%|command)$/;
const UNSEEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu;
const LOOKALIKES = Object.fromEntries([...'аacсeеoоpрxхyуiіjјsѕhһdԁlӏAАBВCСEЕHНKКMМOОPРTТXХoοvνOΟAΑ'].join('').match(/[a-zA-Z][^a-zA-Z]|[^a-zA-Z][a-zA-Z]/g).map(p => /[a-zA-Z]/.test(p[0]) ? [p[1], p[0]] : [p[0], p[1]]));
const SHORT = /^(bit\.ly|tinyurl\.com|t\.co|is\.gd|cutt\.ly|rb\.gy|goo\.gl|shorturl\.at|tiny\.cc|ow\.ly|t\.ly|s\.id|v\.gd)$/;

/** Returns { answer, layers: [{ text, how, parts }], found, blind, strange, described, unknown, hosts }.
 * strange: no part is known here. described: but tldr says what each program is for.
 * answer: stop, blind, careful or none. */
export async function readCommand(typed, rules) {
  const layers = [], found = new Map(), queue = [{ text: typed.trim(), how: '', depth: 0 }];
  let blind = false;
  const add = (rule, text, layer) => {
    const f = found.get(rule.id) || { rule, seen: [] };
    if (f.seen.length < 6 && !f.seen.some(s => s.text === text)) f.seen.push({ text, layer });
    found.set(rule.id, f);
  };
  while (queue.length && layers.length < 24) {
    const { text, how, depth } = queue.shift(), n = layers.length;
    const { flat, tricks } = straighten(text), plain = simplify(flat);
    for (const [id, seen] of tricks) add(BUILT_IN[id], seen, n);
    for (const u of urls(flat)) for (const id of urlTricks(u)) add(BUILT_IN[id], u, n);
    for (const rule of rules) {
      const seen = [];
      if (rule.find.every(line => {
        const hits = line.text.map(t => (/^(sudo|doas)$/.test(t) ? flat : plain).match(pattern(t))?.[0].trim()).filter(Boolean);
        seen.push(...hits);
        return hits.length >= (line.need || 1);
      })) for (const s of seen) add(rule, s.length > 120 ? s.slice(0, 117) + '...' : s, n);
    }
    for (const s of savedAndRun(plain)) add(rules.find(r => r.id === 'download-and-run') || BUILT_IN['runs-from-elsewhere'], shorten(s), n);
    const share = plain.match(FROM_SHARE);
    if (share) add(BUILT_IN['runs-from-elsewhere'], shorten(share[1]), n);
    let parts = explain(flat);
    if (depth && parts.every(p => p.unknown) && !/[\\/|;$&(]|\.\w/.test(flat)) parts = [{ text: shorten(flat), says: 'Just text, not a command.', depth: 0 }];
    layers.push({ text, how, parts });
    const inside = depth < 4 ? await decode(flat) : { texts: [], locked: true };
    if (inside.locked) blind = true;
    for (const t of inside.texts) if (/^(https?:)?\/\/\S+$/i.test(t.text)) add(BUILT_IN['hidden-address'], shorten(t.text), n);
    for (const t of inside.texts) if (t.how === 'Written backwards') add(BUILT_IN['broken-up-words'], shorten(t.text), n);
    for (const t of inside.texts) if (![...layers, ...queue].some(l => l.text === t.text)) queue.push({ ...t, depth: depth + 1 });
  }
  if (queue.length) blind = true; // too many hidden parts to open them all
  const order = { stop: 0, careful: 1, info: 2 };
  const list = [...found.values()].sort((a, b) => order[a.rule.level] - order[b.rule.level]);
  const has = level => list.some(f => f.rule.level === level);
  const hosts = [...new Set(layers.flatMap(l => urls(straighten(l.text).flat)).map(hostOf).filter(Boolean))];
  const unknown = [...new Set(layers.flatMap(l => l.parts).filter(p => p.unknown && !p.file && !p.tldr).map(p => p.unknown))];
  // With no part it knows, "no warning signs" would mean nothing.
  const strange = layers[0].parts.every(p => p.unknown) && !has('careful');
  return { answer: has('stop') ? 'stop' : blind || strange ? 'blind' : has('careful') ? 'careful' : 'none', layers, found: list, blind, strange, described: strange && layers[0].parts.every(p => p.tldr), unknown, hosts };
}

// Takes out the tricks that make a command hard to read, so that the rules see the plain words.
export function straighten(text) {
  const tricks = [];
  const unseen = text.match(UNSEEN);
  if (unseen) tricks.push([/[\u202a-\u202e\u2066-\u2069]|[\u{e0000}-\u{e007f}]/u.test(unseen.join('')) ? 'unseen-direction' : 'unseen-letters', `${unseen.length} hidden ${unseen.length === 1 ? 'character' : 'characters'}`]);
  text = text.replace(UNSEEN, '');
  const gap = text.match(/\S[^\S\n]{40,}(\S.{0,60})|\S(?:[^\S\n]*\n){8,}\s*(\S.{0,60})/);
  if (gap) tricks.push(['pushed-out-of-sight', gap[1] || gap[2]]);
  const swapped = Object.keys(LOOKALIKES).join('');
  const mixed = new RegExp(`[a-z][${swapped}]|[${swapped}][a-z]|[\\uff21-\\uff5a]`, 'i');
  const fake = text.split(/\s+/).find(w => mixed.test(w));
  if (fake) tricks.push(['lookalike-letters', fake]);
  text = text.normalize('NFKC').replace(/[\u0370-\u052f]/g, c => LOOKALIKES[c] || c).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-');
  // Every later search is only fast when the empty space is already short.
  text = tidy(text);

  const before = text;
  // p^ower`shell, cu""rl: only when the pieces make a word that matters, because ` and ^ also have normal uses
  text = text.replace(/(?=[a-z])(?<![a-z][a-z-]*?)[a-z][a-z-]*(?:(?:[\^`]|''|"")[a-z-]+)+/gi, w => { const whole = w.replace(/[\^`'"]/g, ''); return KNOWN.has(whole.toLowerCase()) || /^(https?|bypass|hidden|downloadstring|encodedcommand|webclient)$/i.test(whole) ? whole : w; });
  text = text.replace(/\[char\]\s*\(?\s*(0x[\da-f]+|\d+)(?:\s*\))?/gi, (_, c) => `'${String.fromCharCode(+c)}'`); // [char]105
  text = text.replace(/\(?(["'])((?:(?!\1).)*)\1\s*-f\s*((?:\s*,?\s*(["'])(?:(?!\4).)*\4)+)\)?/gi, // "{1}{0}" -f 'x','ie'
    (all, q, shape, list) => { if (!/\{\d\}/.test(shape)) return all; const w = [...list.matchAll(/(["'])(.*?)\1/g)].map(m => m[2]); return `'${shape.replace(/\{(\d+)\}/g, (_, i) => w[i] ?? '')}'`; });
  const joined = text.replace(/(["'])\s*\+\s*\1/g, ''); // 'ie'+'x'
  const count = t => (t.match(/iex|https?:|invoke|download|powershell|start-process|mshta|webclient/gi) || []).length;
  if (text !== before || count(joined) > count(text) || (joined !== text && /\b(iex|irm|iwr|invoke-\w+|download\w+)\b/i.test(text)))
    tricks.push(['broken-up-words', shorten(joined)]);
  text = joined;
  // Words built from pieces of other words, or names with a * in them so that the real name is not written
  const built = text.match(/%\w+:~-?\d+(,-?\d+)?%|!\w+!!\w+!|(?:%\w+%){3,}|(?:^|[&|;\n]\s*|\/c\s+)%\w+%%\w+%|\b[a-z]:\\+\w*\*\w*\\\S*|[&.]\s*\(?\s*(?:gcm|gal|get-command|get-alias)\b[^)|]*\*[^)|]*|\b(?:gal|get-alias)\s+[^\s*]*\*\S*\s*\|/i);
  if (built) tricks.push(['broken-up-words', built[0].trim()]);
  return { flat: tidy(text).trim() + ' ', tricks };
}

// The same command, written in one plain way, so that a rule needs only one spelling: no folders in front of a shell,
// no sudo or nohup, no quotes around single words, and the switches of rm, rd, del and PowerShell in one order.
function simplify(flat) {
  let t = flat.replace(/\\(?=["'])/g, '').replace(/\b(sc|net|reg|wmic|curl|schtasks|bcdedit|certutil|vssadmin)\.exe\b/gi, '$1').replace(/\d?&?>>?\s*(?:\/dev\/null|nul)(?![\w/])|2>&1/gi, '').replace(/recaptcha\/api/gi, 'api').replace(/\bof=\/dev\/(null|zero)\b/gi, '')
    .replace(/(?<=\b(?:ssh|scp|sftp)\b[^;|&\n]{0,200}) -i \S+/gi, ''); // the key that ssh signs in with
  t = t.replace(/(?<=^|[|;&\n(`"']|\s)(?:\/usr)?(?:\/local)?\/bin\/(?=(?:env|ba|z|da|k)?sh\b|env\b|curl\b|wget\b|rm\b|python|perl|osascript)/gi, '');
  t = t.replace(/(?<=^|[|;&\n(]\s?|\bsudo )(?:sudo|doas|nohup|env|command|setsid)(?: -[A-Za-z]+| \w+=\S+)* (?=[\w./~$"'])/gi, '').replace(/(?<=[|;&\n]\s?)(?:nohup|env|command|setsid) (?=\w)/gi, '');
  t = t.replace(/(["'])([\w$/~.*:\\-]+)\1/g, (all, q, w, i) => /^(https?:|[A-Za-z0-9+/]{40,})/.test(w) ? all : (/[\w]/.test(t[i - 1] || '') ? ' ' : '') + w);
  if (/\b(powershell|pwsh)\b/i.test(t)) t = t.replace(/(?<=\s)[-/]w[a-z]*[\s:]*["']?(?:h[a-z]*|1)\b["']?/gi, '-w hidden');
  t = t.replace(/\brm((?: --?[a-z][\w-]*)+)(?: --)?(?= )/gi, (all, f) => { const has = c => new RegExp(` -\\w*${c}`, 'i').test(f.replace(/ --[\w-]+/g, '')); const r = has('r') || /--recursive/.test(f), x = has('f') || /--force/.test(f); return r && x ? 'rm -rf' + (/--no-preserve-root/.test(f) ? ' --no-preserve-root' : '') : all; });
  t = t.replace(/\b(rd|rmdir|del|erase)((?:\s*\/[a-z](?::\w+)?)*)( [^\s/&|;]+)?((?:\s*\/[a-z](?::\w+)?)*)(?=[\s&|;]|$)/gi, (all, cmd, a, path, b) => { const f = (a + b).toLowerCase(); if (!f) return all; return cmd + ['f', 's', 'q'].filter(c => f.includes('/' + c)).map(c => ' /' + c).join('') + (path || ''); });
  return tidy(t).trim() + ' ';
}

// Downloads a file under a name, and later runs that name
const RUNNERS = '(?:(?:hdiutil \\w+|installer|&|\\.|bash|sh|zsh|invoke-item|ii|open|cmd \\/c|cmd|msiexec \\/\\w+|python3?|perl|node|' + STARTERS + '|(?:powershell|pwsh)(?: -\\w+(?: bypass| hidden)?)*)(?: \\/\\w+| -\\w+)* )*';
// A file on another computer, like \\\\server\\share\\a.exe, that gets started
const FROM_SHARE = new RegExp(`(?:^|[;&|\\n{(]|\\b(?:${STARTERS}|powershell|pwsh|cmd|explorer|msiexec)\\b(?:\\s+[-/][\\w:]+)*)\\s*["'&. ]{0,6}(\\\\\\\\[\\w.@-]+\\\\\\S+)`, 'i');
function savedAndRun(t) {
  const out = [], names = [];
  if (!/\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|downloadfile|bitsadmin|start-bitstransfer|certutil|aria2c|msiexec)\b/i.test(t)) return out;
  const web = t.match(/\bmsiexec\S*(?: \/\S+)* \/(?:i|package)\s*["']?(https?:\S+)/i);
  if (web) out.push(web[0]);
  for (const m of t.matchAll(/\s(?:-o|--output|--output-document|-out\w*|-dest\w*)[ =]["']?([^\s"';&|)]{2,200})/gi)) names.push([m[1], m.index + m[0].length]);
  for (const m of t.matchAll(/downloadfile\([^,]{1,500},\s*["']?([^"')]{2,200})/gi)) names.push([m[1].trim(), m.index + m[0].length]);
  for (const m of t.matchAll(/\b(?:bitsadmin|certutil)\b[^&|;\n]{0,300}?https?:\S+ ["']?([^\s"'&|;]{2,200})/gi)) names.push([m[1], m.index + m[0].length]);
  for (const m of t.matchAll(/\b(?:wget|curl(?=[^&|;\n]{0,300} (?:-\w*O|--remote-name)))\b[^&|;\n]{0,300}?https?:\/\/[^\s"'&|;]*\/([\w.-]{2,100})/gi)) names.push([m[1], m.index + m[0].length]);
  for (const [name, from] of names.slice(0, 20)) {
    if (/^(\/dev\/|-|nul$)/i.test(name)) continue;
    const short = name.replace(/^\.[\\/]/, ''), hit = t.slice(from, from + 3000).match(new RegExp(`(?:^|[;&|\\n{(])\\s*(?:\\\\?["'])?${RUNNERS}(?:\\\\?["'])?(?:\\.[\\\\/])?${short.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w.-])`, 'i'));
    if (hit) out.push(hit[0].replace(/^[\s;&|{(]+/, '') || name);
  }
  return out;
}

// Joins lines that end in \ ^ or `, and leaves one space or one new line of every gap.
// (?<!\s) makes a search start only where a gap starts. Without it, a long gap would take seconds.
function tidy(text) {
  return text.replace(/(?:(?<!\s)\s+)?[\\^`]\r?\n\s*/g, ' ').replace(/\s+/g, gap => gap.includes('\n') ? '\n' : ' ');
}

/** Makes characters that you can't see visible. */
export function showHidden(text) { return text.replace(UNSEEN, '[hidden]').replace(/[^\S\n]{40,}/g, ' [long gap] '); }

const shorten = t => (t = t.replace(/\s+/g, ' ').trim()).length > 120 ? t.slice(0, 117) + '...' : t;

// A clue is plain text. Three dots mean "anything in between", and two dots mean the same but only inside one command.
const cache = new Map();
function pattern(clue) {
  if (!cache.has(clue)) {
    const near = clue.includes(' .. '), body = clue.replace(/^ +| +$/g, '').split(near ? / \.\. / : / *\.\.\. */).map((p, i) => (i && (near || p[0] === '/') ? '(?<=[\\s"\'])' : '') + p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/ /g, '\\s*')).join(near ? '(?:\\.exe)?["\']?[ \\t][^;|&\\n]{0,400}?' : '[\\s\\S]{0,400}?');
    // A clue that starts or ends with a letter must be a whole word, so that "| sh" does not match "| sha256sum".
    // A clue that ends with a space must end there, so that "rm -rf ~ " does not match "rm -rf ~/old".
    cache.set(clue, new RegExp((/^\w/.test(clue) ? '(?<!\\w|\\w-)' : '') + body + (/\w$/.test(clue) ? '(?!\\w)' : / $/.test(clue) ? '(?=[\\s;&|"\')]|$)' : ''), 'i'));
  }
  return cache.get(clue);
}

// ---- addresses
function urls(text) {
  return [...new Set(text.match(/\b(?:https?|ftp):\/\/[^\s"'`<>|;)}\],]+/gi) || [])];
}
function hostOf(url) { try { return new URL(url).hostname; } catch { return ''; } }
function urlTricks(url) {
  let u;
  try { u = new URL(url); } catch { return []; }
  const out = [], host = u.hostname;
  if (u.username && /\.|%2e/i.test(u.username)) out.push('fake-address');
  if (/^\d+(\.\d+){3}$|^\[/.test(host) && !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\])/.test(host)) out.push('number-address');
  if (/(^|\.)xn--/.test(host)) out.push('lookalike-letters');
  if (SHORT.test(host)) out.push('short-link');
  return out;
}

// ---- opening text that is written in code
async function decode(text) {
  const texts = [];
  let locked = /createdecryptor|aesmanaged|\.aes\b|rijndael|tripledes/i.test(text);
  const push = (t, how) => { t = t.replace(/\0+$/, '').trim(); if (t.length > 3) texts.push({ text: t, how }); };
  for (const m of text.matchAll(/(?<![\w+/=.:-])[A-Za-z0-9+/]{16,}={0,2}(?![\w+/=])/g)) {
    const word = m[0], before = text.slice(Math.max(0, m.index - 30), m.index);
    if (/^[\da-f]+$/i.test(word) || /^[A-Za-z]+$/.test(word) || /^\/|^[a-z]+\/[a-z]+/i.test(word) || /(ssh-\w+|sha\d+[-:=]?)\s*$/i.test(before)) continue;
    let raw;
    try { raw = Uint8Array.from(atob(word.replace(/=+$/, '')), c => c.charCodeAt(0)); } catch { continue; }
    const plain = readable(raw) ?? readable(await unpack(raw));
    if (plain) push(plain, 'Written in Base64 code');
    else if (word.length >= 80) locked = true;
  }
  for (const m of text.matchAll(/(?:\\x[\da-f]{2}){6,}/gi)) push(m[0].replace(/\\x(..)/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'Written in hex code');
  for (const m of text.matchAll(/(?<![\w])(?:[\da-f]{2}){12,}(?![\w])/gi)) {
    const plain = readable(Uint8Array.from(m[0].match(/../g), h => parseInt(h, 16)));
    if (plain) push(plain, 'Written in hex code'); else if (m[0].length > 128) locked = true;
  }
  for (const m of text.matchAll(/(?:\b\d{2,3}\s*,\s*){8,}\d{2,3}\b/g)) {
    const plain = readable(Uint8Array.from(m[0].split(','), Number));
    if (plain) push(plain, 'Written as letter numbers');
  }
  if (/\[-1\s*\.\.\s*-|\|\s*rev\b|::reverse|righttoleft/i.test(text)) {
    const words = [...text.matchAll(/(["'])((?:(?!\1).){6,})\1/g)].map(m => [...m[2]].reverse().join('')).filter(w => /http|iex|curl|power|invoke|bash/i.test(w));
    words.length ? words.forEach(w => push(w, 'Written backwards')) : locked = true;
  }
  if (/%[2-7][\da-f](%[2-7][\da-f]){5,}/i.test(text)) { try { push(decodeURIComponent(text), 'Written in web address code'); } catch { locked = true; } }
  return { texts, locked };
}

function readable(raw) {
  if (!raw || raw.length < 4) return null;
  const wide = raw.length % 2 === 0 && raw.filter((b, i) => i % 2 && !b).length > raw.length * 0.4;
  const text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(raw);
  const good = [...text].filter(c => /[\x20-\x7e\t\r\n]/.test(c)).length;
  return good / text.length > 0.95 && /[a-z]{2}/i.test(text) ? text : null;
}

async function unpack(raw) {
  for (const kind of raw[0] === 0x1f && raw[1] === 0x8b ? ['gzip'] : raw[0] === 0x78 ? ['deflate', 'deflate-raw'] : ['deflate-raw']) {
    try {
      const out = new Blob([raw]).stream().pipeThrough(new DecompressionStream(kind)).getReader();
      const all = [];
      for (let size = 0; size < 1e6;) { const { done, value } = await out.read(); if (done) return new Uint8Array(all.flat()); all.push([...value]); size += value.length; }
    } catch { /* not packed this way */ }
  }
  return null;
}

// ---- explaining it
export function explain(flat, depth = 0, system = systemOf(flat)) {
  const parts = [];
  for (const text of split(flat)) {
    const part = { text, says: '', depth };
    parts.push(part);
    if (/^(#|::|rem\b)/i.test(text)) { part.says = 'A note. It does nothing, so what it claims proves nothing.'; continue; }
    const link = urls(text).map(hostOf).filter(Boolean), to = link.length ? ` from ${[...new Set(link)].join(' and ')}` : '';
    const words = text.replace(/^[&.]\s+|^[({]\s*/, '').replace(/^(\w+=("[^"]*"|'[^']*'|\S*)\s+)+(?=\S)/, '');
    const name = commandName(lastPart(words.match(/^(?:"([^"]+)"|'([^']+)'|([^\s("'|]+))/)?.slice(1).find(Boolean) || '')).toLowerCase();
    const known = KNOWN.get(name), phrase = PHRASES.find(([re]) => re.test(text));
    part.says = (/^new-object$/.test(name) && phrase?.[1] || known || phrase?.[1] || '').replace('something{to}', `something${to || ' from the internet'}`).replace('{to}', to);
    if (known) for (const [re, list] of OPTIONS) if (re.test(name)) for (const [look, says] of list) if (look.test(' ' + words)) part.says += ' ' + says;
    if (!part.says && /^[&.]\s/.test(text)) { part.says = 'Runs a file. What the file does can’t be seen from here.'; part.unknown = shorten(words); part.file = true; }
    if (!part.says && /^\$?[({\["'$]/.test(words)) part.says = 'Works out a value for another part.';
    if (!part.says) {
      part.unknown = shorten(name || words);
      part.file = /[\\/.]/.test(words.split(/\s/)[0]);
      const first = words.match(/^\S+/)?.[0] || '';
      part.tldr = whatFor(first, words.slice(first.length), system);
      part.says = part.tldr || (part.file ? 'Runs a file. What the file does can’t be seen from here.' : 'Runs a program that this page doesn’t know.');
    }
    if (depth < 3) for (const inner of insides(words, name)) if (inner.trim() && inner.trim() !== text) parts.push(...explain(inner, depth + 1, system));
  }
  return parts;
}

// Commands that sit inside another command.
function insides(text, name) {
  const out = [];
  let end = 0;
  for (const m of text.matchAll(/[$<]\(|`(?=\w)/g)) {
    const from = m.index + m[0].length;
    if (from <= end) continue; // it is inside the one before, which gets opened on its own
    if (m[0] === '`') { const close = text.indexOf('`', from); if (close < 0) continue; end = close; }
    else {
      let level = 1;
      for (end = from; end < text.length; end++) if (!(level += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0)) break;
    }
    out.push(text.slice(from, end));
    end++;
  }
  if (out.length) return [...new Set(out)];
  if (!SHELLS.test(name)) return out;
  let rest = text.replace(/^\S+\s*/, '');
  if (/^(bash|sh|zsh|dash|su)$/.test(name)) { const m = rest.match(/(?:^|\s)-\w*c\s+(["'])([\s\S]*)\1/); return m ? [m[2]] : []; }
  if (/^(powershell|pwsh)$/.test(name)) {
    if (/\s[-/]e\w*\s+[\w+/=]{16,}/i.test(' ' + rest)) return []; // the coded part is opened on its own
    const m = rest.match(/(?:^|\s)[-/](?:c|command)\s+([\s\S]+)/i) || rest.match(/^(?:[-/]\w+(?:\s+(?:hidden|h|bypass|unrestricted|remotesigned|\d+|mta|sta))?\s+)*((?![-/])[\s\S]+)/i);
    rest = m ? m[1] : '';
  } else if (name === 'cmd') rest = rest.match(/\/[ckr]\s*([\s\S]+)/i)?.[1] || '';
  else rest = rest.replace(/^(?:(?:--?|\/)[\w-]+(?:=\S+)?\s+|""\s+|\w+=\S*\s+)+/, '');
  if (/^(iex|invoke-expression|foreach-object|%)$/.test(name) && !/^[("'{&]/.test(rest)) return [];
  return [rest.trim().replace(/^(["'])([\s\S]*)\1$/, '$2').replace(/^[&.]?\s*[{(]([\s\S]*)[)}]$/, '$1')];
}

// Cuts at ; | & && || and new lines, but not inside quotes or brackets.
function split(text) {
  const out = [];
  let part = '', quote = '', level = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ''; part += c; continue; }
    if (c === '"' || (c === "'" && !/\w/.test(text[i - 1] || ''))) { quote = text.indexOf(c, i + 1) > 0 ? c : ''; part += c; continue; }
    if (c === '#' && !level && /^\s*$/.test(part) || c === '#' && /\s/.test(text[i - 1] || '') && !level) { // a note runs to the end of the line
      out.push(part); part = '';
      const end = text.indexOf('\n', i);
      out.push(text.slice(i, end < 0 ? undefined : end)); i = end < 0 ? text.length : end;
      continue;
    }
    if ('({['.includes(c)) level++;
    if (')}]'.includes(c) && level) level--;
    const cut = c === '\n' || (!level && (c === ';' || c === '|' || (c === '&' && (text[i + 1] === '&' || (/\s/.test(text[i - 1] || '') && /\s/.test(text[i + 1] || ' ') && part.trim())))));
    if (cut) { out.push(part); part = ''; if (c !== '\n') level = 0; if (text[i + 1] === c && c !== '\n') i++; continue; }
    part += c;
  }
  out.push(part);
  return out.map(p => p.trim()).filter(p => p && !/^[)}\]]+$/.test(p));
}

// Signs that need more than a list of words.
export const BUILT_IN = Object.fromEntries([
  { id: 'unseen-direction', level: 'stop', title: 'Has hidden marks that change how it looks', why: 'It holds marks that you can’t see, which reorder or hide letters. What you see is not what would run.', normal: 'Real commands do not have these.' },
  { id: 'unseen-letters', level: 'careful', title: 'Has characters you can’t see', why: 'It holds hidden characters, so what you see is not what would run.', normal: 'Sometimes a hidden character slips in when you copy from a web page. Type the command yourself instead.' },
  { id: 'lookalike-letters', level: 'stop', title: 'Uses letters that only look normal', why: 'It uses letters from another alphabet that look like English ones, to fake a name or a web address.', normal: 'Real install commands do not do this.' },
  { id: 'broken-up-words', level: 'stop', title: 'Words are broken up to hide them', why: 'It cuts words into pieces or adds extra signs, so that antivirus tools and people do not notice them.', normal: 'Nobody writes a normal command like this.' },
  { id: 'hidden-address', level: 'stop', title: 'The web address is hidden', why: 'The address is written in code, so that you do not see where the command goes.', normal: 'Real install guides show you the address.' },
  { id: 'fake-address', level: 'stop', title: 'The web address is a fake', why: 'The well-known name before the @ is only decoration. The real address comes after it.', normal: 'Real download links do not do this.' },
  { id: 'pushed-out-of-sight', level: 'careful', title: 'A part is pushed out of sight', why: 'A long empty gap moves the rest of the command to where you would not see it.', normal: 'It can happen by accident when you copy a table or a page.' },
  { id: 'number-address', level: 'careful', title: 'Uses an address made of numbers', why: 'The address is a bare number and not a name, so you can’t tell who owns it.', normal: 'Fine for your own server. Real companies use a name.' },
  { id: 'runs-from-elsewhere', level: 'careful', title: 'Runs a file from another computer', why: 'It starts a file that is on somebody else’s computer, so you can’t check it first.', normal: 'Offices do this on their own network. A website should never ask for it.' },
  { id: 'short-link', level: 'careful', title: 'Uses a short link', why: 'A short link hides the real address.', normal: 'Rare in official install guides.' },
].map(r => [r.id, r]));
