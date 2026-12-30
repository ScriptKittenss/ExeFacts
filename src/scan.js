// Holds the rules against what reader.js found, and picks the big answer.
import { Help } from './open.js';
import { latin1, readExe } from './reader.js';

const CHUNK = 8 << 20, OVERLAP = 512;

/** Returns { answer, blind, partly, found: [{ rule, seen: [{ text, at, inside }] }], exe }.
 * answer: stop, blind, careful, partly or none. at: place in the file, or -1. inside: the name of the packed file it was in. */
export async function scan(bytes, fileName, rules, tick = async () => {}, limits = {}) {
  const help = new Help({ pause: () => tick(null), ...limits }), exe = await readExe(bytes, help);
  // Signs must come together in one program, or in files that were packed next to each other
  const units = [exe, ...exe.programs.map(p => p.exe), ...exe.groups].filter(u => u.layers.length);
  const total = units.reduce((n, u) => n + u.layers.reduce((n, l) => n + l.bytes.length, 0), 0);
  let done = 0, rest = Date.now();
  const step = async n => { done += n; if (Date.now() - rest > 30) { await tick(done / total); rest = Date.now(); } };
  const all = new Map(), stop = Math.max(help.until, Date.now()) + 60000; // rule -> what was seen
  for (const unit of units) {
    if (Date.now() > stop) { exe.full = true; break; }
    for (const { rule, seen } of await hold(unit, rules, step)) {
      const before = all.get(rule);
      if (before) before.push(...seen.filter(s => !before.some(t => t.text === s.text && t.inside === s.inside))); else all.set(rule, seen);
    }
  }
  const found = [...all].map(([rule, seen]) => ({ rule, seen }));
  const trick = nameTrick(fileName);
  if (trick) found.unshift({ rule: trick, seen: [{ text: fileName.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '[hidden mark]'), at: -1, inside: '' }] });
  // Real programs are not mostly empty. Some malware is, because big files are too large for many scanners.
  if (bytes.length > 100e6 && exe.map.filter(p => p.level < 0.01).length > exe.map.length * 0.6)
    found.push({ rule: FILLER, seen: [{ text: 'Long runs of empty bytes', at: Math.floor(exe.map.findLastIndex(p => p.level < 0.01) / exe.map.length * bytes.length), inside: '' }] });
  const order = { stop: 0, careful: 1, info: 2 };
  found.sort((a, b) => order[a.rule.level] - order[b.rule.level]);
  const has = level => found.some(f => f.rule.level === level);
  // Programs inside it that can't be read count too, even when they are small
  const shut = exe.programs.filter(p => p.exe.blind && p.exe.blind.why !== 'limit').map(p => ({ name: p.name, ...p.exe.blind }));
  const partly = exe.full || exe.unread > 1 / 3 || shut.length > 0;
  return { answer: has('stop') ? 'stop' : exe.blind ? 'blind' : has('careful') ? 'careful' : partly ? 'partly' : 'none', blind: exe.blind, partly, shut, found, exe };
}

// Holds the rules against one program, or against one group of files
async function hold(unit, rules, step) {
  const clues = new Map(), main = unit.layers[0], inside = main.name; // clue -> what we saw, or null
  for (const r of rules) for (const line of r.find) {
    for (const t of line.text || []) clues.set('text:' + t, null);
    for (const t of line.exact || []) clues.set('exact:' + t, null);
    for (const c of line.calls || []) clues.set('calls:' + c, null);
    for (const l of line.libs || []) { const at = unit.libs?.get(l.toLowerCase()); clues.set('libs:' + l, at === undefined ? null : { text: l, at: inside ? -1 : at, inside }); }
  }
  const known = new Map();
  for (const [name, at] of [...unit.calls || [], ...unit.names || []]) for (const n of [name, name.replace(/(Ex)?[AW]$/, '')]) known.set(n, { text: name, at: inside ? -1 : at, inside: inside || (at < 0 ? 'the unpacked code' : '') });
  for (const key of clues.keys()) if (key.startsWith('calls:') && known.has(key.slice(6))) clues.set(key, known.get(key.slice(6)));

  const open = () => [...clues].filter(([k, seen]) => seen === null && !k.startsWith('libs:')).map(([k]) => k);
  const finders = {}; // one for scripts and one for everything else
  for (const layer of unit.layers) {
    const finder = finders[!!layer.script] ||= makeFinder(open(), !!layer.script);
    for (let at = 0; at < layer.bytes.length; at += CHUNK) {
      const part = layer.bytes.subarray(at, at + CHUNK + OVERLAP);
      finder(plainText(part), (key, text, i) => { clues.get(key) || clues.set(key, { text, at: layer.name ? -1 : at + plainText(part, i), inside: layer.name }); });
      await step(Math.min(CHUNK, layer.bytes.length - at));
    }
  }

  const found = [];
  for (const rule of rules) {
    const seen = [];
    const ok = rule.find.every(line => {
      const hits = ['text', 'exact', 'calls', 'libs'].flatMap(k => (line[k] || []).map(c => clues.get(`${k}:${c}`))).filter(x => x !== null);
      seen.push(...hits);
      return hits.length >= (line.need || 1);
    });
    if (ok) found.push({ rule, seen: seen.filter((s, i) => !seen.some((t, k) => t.text.includes(s.text) && (t.text !== s.text || k < i))) });
  }
  return found;
}

// Keeps the readable letters. Windows often stores text as two bytes per letter: those become one.
// With stop, it gives the place in b that letter number stop came from.
function plainText(b, stop = -1) {
  const out = new Uint8Array(b.length);
  let n = 0, wide = false;
  const ok = c => c >= 32 && c < 127;
  for (let i = 0; i < b.length;) {
    if (n === stop && ok(b[i])) return i;
    if (ok(b[i])) {
      if (b[i + 1] === 0 && (wide || (ok(b[i + 2]) && b[i + 3] === 0))) { out[n++] = b[i]; i += 2; wide = true; continue; }
      out[n++] = b[i++]; wide = false;
    } else {
      if (n && out[n - 1] !== 10) out[n++] = 10;
      i++; wide = false;
    }
  }
  return out.subarray(0, n);
}

// Looks for all clues in one go. The first three letters of each clue pick a drawer,
// so at most places in the file there is nothing to compare.
function makeFinder(keys, inside) {
  const drawer = (a, b, c) => (a & 31) << 10 | (b & 31) << 5 | c & 31; // & 31 also makes A and a the same
  const drawers = new Array(32768).fill(null);
  for (const key of keys) {
    const cut = key.indexOf(':'), clue = key.slice(cut + 1), kind = key.slice(0, cut), exact = kind !== 'text', call = kind === 'calls';
    if (call && !inside && clue.length < 12) continue; // short function names appear in text by luck
    const want = Array.from(exact ? clue : clue.toLowerCase(), c => c.charCodeAt(0));
    (drawers[drawer(...want)] ||= []).push({ key, clue, exact, call, want });
  }
  const letter = c => c >= 97 && c <= 122 || c >= 65 && c <= 90 || c >= 48 && c <= 57 || c === 95;
  return (text, hit) => {
    for (let i = 0; i + 2 < text.length; i++) {
      const list = drawers[drawer(text[i], text[i + 1], text[i + 2])];
      if (!list) continue;
      for (const c of [...list]) {
        const size = c.want.length;
        let k = 0;
        for (; k < size; k++) {
          const t = text[i + k];
          if ((!c.exact && t >= 65 && t <= 90 ? t + 32 : t) !== c.want[k]) break;
        }
        if (k < size) continue;
        // Some programs look functions up by name while running, so the name is only text: want the whole word.
        if (c.call && !inside && (letter(text[i - 1]) || !/^(Ex)?[AW]?(\W|$)/.test(latin1(text.subarray(i + size, i + size + 4))))) continue;
        hit(c.key, c.call ? c.clue : around(text, i, size), i);
        list.splice(list.indexOf(c), 1);
      }
      if (!list.length) drawers[drawer(text[i], text[i + 1], text[i + 2])] = null;
    }
  };
}

function around(text, i, size) {
  let from = i, to = i + size;
  while (from > 0 && i - from < 24 && text[from - 1] !== 10) from--;
  while (to < text.length && to - i - size < 24 && text[to] !== 10) to++;
  return latin1(text.subarray(from, to)).trim();
}

// "photo.jpg.exe" and names written backwards are old tricks to look like another kind of file.
function nameTrick(name) {
  if (/[\u202a-\u202e\u2066-\u2069]/.test(name)) return { ...NAME_TRICK, level: 'stop' };
  return /\.(pdf|jpe?g|png|gif|mp4|mp3|txt|docx?|xlsx?|zip|rar)\s*\.(exe|scr|com)$/i.test(name) ? NAME_TRICK : null;
}
const NAME_TRICK = {
  id: 'fake-file-name', level: 'stop', title: 'Its name pretends to be another kind of file',
  why: 'It wants you to think it is a picture or a document, but it is a program.', normal: 'Almost no normal program does this.',
};
const FILLER = {
  id: 'empty-filler', level: 'careful', title: 'Made much bigger with empty data',
  why: 'Most of this file is empty. That can be a trick to make it too big for virus scanners.', normal: 'Rare. A program normally has no reason to be mostly empty.',
};
