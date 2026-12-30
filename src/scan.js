// Holds the rules against what reader.js found, and picks the big answer.
import { latin1, readExe } from './reader.js';

const CHUNK = 8 << 20, OVERLAP = 512;

/** Returns { answer, blind, found: [{ rule, seen: [{ text, at, inside }] }], exe }.
 * answer: stop, blind, careful or none. at: place in the file, or -1. inside: a script packed in the file. */
export async function scan(bytes, fileName, rules, tick = async () => {}) {
  const exe = await readExe(bytes);
  const clues = new Map(); // clue -> what we saw, or null
  for (const r of rules) for (const line of r.find) {
    for (const t of line.text || []) clues.set('text:' + t, null);
    for (const c of line.calls || []) clues.set('calls:' + c, null);
    for (const l of line.libs || []) clues.set('libs:' + l, exe.libs.has(l.toLowerCase()) ? { text: l, at: exe.libs.get(l.toLowerCase()), inside: '' } : null);
  }
  const known = new Map();
  for (const [name, at] of [...exe.calls, ...exe.names]) for (const n of [name, name.replace(/(Ex)?[AW]$/, '')]) known.set(n, { text: name, at, inside: '' });
  for (const key of clues.keys()) if (key.startsWith('calls:') && known.has(key.slice(6))) clues.set(key, known.get(key.slice(6)));

  let done = 0;
  const total = exe.layers.reduce((n, l) => n + l.bytes.length, 0);
  for (const layer of exe.layers) {
    const finder = makeFinder([...clues].filter(([k, seen]) => seen === null && !k.startsWith('libs:')).map(([k]) => k), layer.name !== '');
    for (let at = 0; at < layer.bytes.length; at += CHUNK) {
      const part = layer.bytes.subarray(at, at + CHUNK + OVERLAP);
      finder(plainText(part), (key, text, i) => clues.set(key, { text, at: layer.name ? -1 : at + plainText(part, i), inside: layer.name }));
      done += Math.min(CHUNK, layer.bytes.length - at);
      if (layer.bytes.length > 1 << 20) await tick(done / total);
    }
  }

  const found = [];
  for (const rule of rules) {
    const seen = [];
    const ok = rule.find.every(line => {
      const hits = ['text', 'calls', 'libs'].flatMap(k => (line[k] || []).map(c => clues.get(`${k}:${c}`))).filter(x => x !== null);
      seen.push(...hits);
      return hits.length >= (line.need || 1);
    });
    if (ok) found.push({ rule, seen: seen.filter((s, i) => !seen.some((t, k) => t.text.includes(s.text) && (t.text !== s.text || k < i))) });
  }
  const trick = nameTrick(fileName);
  if (trick) found.unshift({ rule: trick, seen: [{ text: fileName.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '[hidden mark]'), at: -1, inside: '' }] });
  // Real programs are not mostly empty. Some malware is, because big files are too large for many scanners.
  if (bytes.length > 100e6 && exe.map.filter(p => p.level < 0.01).length > exe.map.length * 0.6)
    found.push({ rule: FILLER, seen: [{ text: 'Long runs of empty bytes', at: Math.floor(exe.map.findLastIndex(p => p.level < 0.01) / exe.map.length * bytes.length), inside: '' }] });
  const order = { stop: 0, careful: 1, info: 2 };
  found.sort((a, b) => order[a.rule.level] - order[b.rule.level]);
  const has = level => found.some(f => f.rule.level === level);
  return { answer: has('stop') ? 'stop' : exe.blind ? 'blind' : has('careful') ? 'careful' : 'none', blind: exe.blind, found, exe };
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
    const cut = key.indexOf(':'), clue = key.slice(cut + 1), exact = key.slice(0, cut) === 'calls';
    if (exact && !inside && clue.length < 12) continue; // short function names appear in text by luck
    const want = Array.from(exact ? clue : clue.toLowerCase(), c => c.charCodeAt(0));
    (drawers[drawer(...want)] ||= []).push({ key, clue, exact, want });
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
        if (c.exact && !inside && (letter(text[i - 1]) || !/^(Ex)?[AW]?(\W|$)/.test(latin1(text.subarray(i + size, i + size + 4))))) continue;
        hit(c.key, c.exact ? c.clue : around(text, i, size), i);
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
