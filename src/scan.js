// Holds the rules against what reader.js found, and picks the big answer.
import { describe, hasLib, pickApp, toolParts } from './about.js';
import { BAD_SCRIPT, checkFiles, fileAnswer, readArchive, riskyParts, shownName, textOf } from './archive.js';
import { readCommand } from './command.js';
import { cutEnding, isType } from './file-types.js';
import { archiveKind } from './kinds.js';
import { Help } from './open.js';
import { latin1, readExe } from './reader.js';
import { judgeShortcut, readShortcut } from './shortcut.js';

const CHUNK = 8 << 20, OVERLAP = 512;

/** Returns { answer, blind, partly, found: [{ rule, seen: [{ text, at, inside }] }], exe }.
 * commandRules are for the scripts and shortcuts that are packed inside. tools are the rules that say what a program was made with: they fill about, and never change the answer. answer: stop, blind, careful, partly or none. at: place in the file, or -1. inside: the name of the packed file it was in. */
export async function scan(bytes, fileName, rules, tick = async () => {}, limits = {}, commandRules = [], tools = []) {
  const help = new Help({ pause: () => tick(null, start - help.files), ...limits }), start = help.files, kind = archiveKind(bytes, fileName);
  const exe = kind ? await readArchive(bytes, kind, help) : await readExe(bytes, help);
  // Signs must come together in one program, or in files that were packed next to each other
  const parts = [exe, ...exe.programs.map(p => p.exe), ...exe.groups].filter(u => u.layers.length), code = parts.filter(u => u.code), warnings = rules.filter(r => r.level !== 'info');
  const units = parts.filter(u => !u.code);
  for (let i = 0; i < code.length; i += 64) units.push({ code: true, many: code.slice(i, i + 64), layers: code.slice(i, i + 64).flatMap(u => u.layers) });
  let app = null;
  try { app = pickApp(exe, fileName); } catch { /* odd programs in it: then it is only about the file itself */ }
  const about = [app && { ...app, role: 'app' }, !kind && { name: fileName, exe, role: app ? 'installer' : 'file' }].filter(Boolean);
  for (const a of about) try { a.parts = toolParts(a.exe, a.name, exe.programs); } catch { a.parts = { libs: new Map() }; }
  const total = units.reduce((n, u) => n + u.layers.reduce((n, l) => n + l.bytes.length, 0), 0);
  let done = 0, rest = Date.now();
  const step = async n => { done += n; if (Date.now() - rest > 30) { await tick(done / total); rest = Date.now(); } };
  const all = new Map(), stop = Math.max(help.until, Date.now()) + 60000; // rule -> what was seen
  for (const unit of units) {
    if (Date.now() > stop) { exe.full = true; break; }
    for (const { rule: whole, seen, expected } of unit.code ? await holdMany(unit.many, warnings, step) : await hold(unit, rules, step, about.find(a => a.exe === unit), tools)) {
      const rule = expected ? mild(whole, expected) : whole, before = all.get(rule);
      if (before) before.push(...seen.filter(s => !before.some(t => t.text === s.text && t.inside === s.inside))); else all.set(rule, seen);
    }
  }
  // Where it is expected, the sign is only an ability. One place where it is not makes it a warning again.
  const found = [...all].filter(([rule]) => !rule.expected?.big || !all.has(rule.expected.big)).map(([rule, seen]) => ({ rule, seen }));
  const files = kind ? await checkFiles(exe, commandRules, () => step(0)) : null;
  if (files) {
    exe.full ||= files.full;
    for (const f of [...found]) if (f.rule.level === 'careful') { f.seen = f.seen.filter(s => !files.quiet.has(s.inside)); if (!f.seen.length) found.splice(found.indexOf(f), 1); }
    for (const f of files.found) { const same = found.find(x => x.rule === f.rule); if (same) same.seen.push(...f.seen); else found.push(f); }
    for (const { name } of exe.files) { const trick = nameTrick(shownName(name), true); if (trick) found.push({ rule: trick, seen: [{ text: showMarks(shownName(name)), at: -1, inside: name }] }); }
  }
  const scripts = commandRules.length ? await badScripts(units, commandRules, () => step(0), new Set(exe.files?.map(f => f.name))) : [];
  if (scripts.length) found.push({ rule: BAD_SCRIPT, seen: scripts });
  for (const a of about) try { a.text = describe(a.exe, a.name, a.role, a.parts, a.tools || []); a.text.sure = a.sure !== false; } catch { /* odd headers: the rest of the report still works */ }
  // Many programs hold small helpers. Only an installer or a file that unpacks itself is about the program in it.
  const outer = about.find(a => a.exe === exe), wraps = kind || outer?.text?.role === 'installer' && outer.tools?.some(t => t.rule.kind === 'installer') || exe.ranges.some(r => r.kind === 'opened' && r.at >= exe.end && r.end - r.at > bytes.length / 2);
  if (outer?.text && !wraps) outer.text.role = 'file';
  exe.about = about.filter(a => wraps || a === outer).map(a => a.text).filter(Boolean);
  for (const { name, what, company } of exe.about) {
    const odd = [name, what, company].find(oddLetters);
    if (odd && !found.some(f => f.rule === ODD_LETTERS)) found.push({ rule: ODD_LETTERS, seen: [{ text: odd, at: -1, inside: '' }] });
  }
  const trick = nameTrick(fileName);
  if (trick) found.unshift({ rule: trick, seen: [{ text: showMarks(fileName), at: -1, inside: '' }] });
  // Real programs are not mostly empty. Some malware is, because big files are too large for many scanners.
  if (bytes.length > 100e6 && exe.map.filter(p => p.level < 0.01).length > exe.map.length * 0.6)
    found.push({ rule: FILLER, seen: [{ text: 'Long runs of empty bytes', at: Math.floor(exe.map.findLastIndex(p => p.level < 0.01) / exe.map.length * bytes.length), inside: '' }] });
  // Some rules have a weaker twin, for files that only know a setting. It is left out when the strong one was found.
  for (const f of [...found]) if (f.rule.unless && found.some(x => x.rule.id === f.rule.unless)) found.splice(found.indexOf(f), 1);
  const order = { stop: 0, careful: 1, info: 2 };
  found.sort((a, b) => order[a.rule.level] - order[b.rule.level]);
  const has = level => found.some(f => f.rule.level === level);
  // Programs inside it that can't be read count too, even when they are small
  const shut = [...exe.programs.filter(p => p.exe.blind && p.exe.blind.why !== 'limit').map(p => ({ name: p.name, ...p.exe.blind })), ...files?.shut || []];
  const partly = exe.full || exe.unread > 1 / 3 || shut.length > 0;
  // In an archive, each file that can start something has its own answer, the worst one first
  const worst = ['stop', 'careful', 'blind', 'none'];
  const names = new Set(exe.files?.map(f => f.name)), marked = found.filter(f => f.rule.level !== 'info').flatMap(f => f.seen.map(s => s.inside)).filter(inside => names.has(inside));
  exe.items = [...new Set([...files?.items || [], ...marked])].map(name => ({ name, answer: fileAnswer(name, found, shut) })).sort((a, b) => worst.indexOf(a.answer) - worst.indexOf(b.answer) || isType(b.name, 'program') - isType(a.name, 'program'));
  if (kind && !exe.items.length && !exe.blind && !partly && !files.quiet.size && !found.some(f => f.rule.level !== 'info')) return { answer: 'empty', blind: null, partly, shut, found, exe };
  return { answer: has('stop') ? 'stop' : exe.blind ? 'blind' : has('careful') ? 'careful' : partly ? 'partly' : 'none', blind: exe.blind, partly, shut, found, exe };
}

// Scripts and shortcuts that are packed inside a program go through the command checker too.
async function badScripts(units, rules, step, done) {
  const seen = [], stop = Date.now() + 5000;
  for (const l of units.flatMap(u => u.layers)) {
    if (!isType(l.name, 'shellScript', 'windowsScript', 'shortcut') || l.bytes.length > 60000 || seen.length > 7 || Date.now() > stop || done.has(l.name)) continue;
    await step();
    try {
      const link = isType(l.name, 'shortcut') && readShortcut(l.bytes), text = link ? link.script : textOf(l.bytes);
      if (!text.trim()) continue;
      const r = await readCommand(text, rules);
      seen.push(...riskyParts(link ? judgeShortcut(r, link.hides) : r, l.name).flatMap(f => f.seen));
    } catch { /* not a script that it can read */ }
  }
  return seen;
}

// The same rule as a common ability, with the reason why it is normal in this place
const milds = new Map();
function mild(rule, expected) {
  if (!milds.has(expected)) milds.set(expected, { ...rule, level: 'info', expected: { big: rule, what: expected.what } });
  return milds.get(expected);
}

// The same for many small files that must not add up. First all of them together: if that finds nothing, none of them has it.
async function holdMany(units, rules, step) {
  const found = await hold({ layers: units.flatMap(u => u.layers) }, rules, units.length > 1 ? async () => {} : step);
  if (units.length === 1 || !found.length) { if (units.length > 1) await step(units.reduce((n, u) => n + u.layers[0].bytes.length, 0)); return found; }
  const half = units.length >> 1;
  return [...await holdMany(units.slice(0, half), rules, step), ...await holdMany(units.slice(half), rules, step)];
}

// Holds the rules against one program, or against one group of files
async function hold(unit, rules, step, about = null, tools = []) {
  const clues = new Map(), main = unit.layers[0], inside = main.name; // clue -> what we saw, or null
  for (const r of rules) for (const line of r.find) {
    for (const t of line.text || []) clues.set('text:' + t, null);
    for (const t of line.exact || []) clues.set('exact:' + t, null);
    for (const c of line.calls || []) clues.set('calls:' + c, null);
    for (const e of r.expected || []) for (const t of e.text) clues.set('text:' + t, null);
    for (const l of line.libs || []) { const at = unit.libs?.get(l.toLowerCase()); clues.set('libs:' + l, at === undefined ? null : { text: l, at: inside ? -1 : at, inside }); }
  }
  const marks = about ? tools.flatMap((rule, i) => rule.find.flatMap(line => (line.text || []).map(t => [`tool:${i}:${t}`, rule]))) : [];
  const known = new Map();
  for (const [name, at] of [...unit.calls || [], ...unit.names || []]) for (const n of [name, name.replace(/(Ex)?[AW]$/, '')]) known.set(n, { text: name, at: inside ? -1 : at, inside: inside || (at < 0 ? 'the unpacked code' : '') });
  for (const key of clues.keys()) if (key.startsWith('calls:') && known.has(key.slice(6))) clues.set(key, known.get(key.slice(6)));

  const open = () => [...clues].filter(([k, seen]) => seen === null && !k.startsWith('libs:')).map(([k]) => k);
  const finders = {}; // one for scripts and one for everything else
  const wanted = new Map(marks), marked = new Map(), code = new Set(unit.layers.filter((l, i) => !i || /the unpacked code$/.test(l.name))); // the words of tools count only in the program itself, not in what is packed in it
  const inBox = at => unit.ranges?.some(r => r.kind === 'opened' && at > r.at + 64 && at < r.end);
  for (const layer of unit.layers) {
    const mine = code.has(layer) && wanted.size > 0, finder = mine ? makeFinder([...open(), ...[...wanted.keys()].filter(k => !marked.has(k))], false) : finders[!!layer.script] ||= makeFinder(open(), !!layer.script);
    for (let at = 0; at < layer.bytes.length; at += CHUNK) {
      const part = layer.bytes.subarray(at, at + CHUNK + OVERLAP);
      let tries = 0;
      finder(plainText(part), (key, text, i, more) => {
        const rule = wanted.get(key);
        if (rule) {
          const words = more(), m = rule.version ? new RegExp(rule.version).exec(words) : [words];
          if (!m || m.index > 0 && !rule.version) return false;
          const place = at + plainText(part, i);
          if (++tries < 200 && layer === unit.layers[0] && inBox(place)) return false;
          marked.set(key, { version: rule.version ? m[1] || '' : '', text: (rule.version ? m[0] : text).slice(0, 80), at: layer.name ? -1 : place, inside: layer.name });
          return;
        }
        clues.get(key) || clues.set(key, { text, at: layer.name ? -1 : at + plainText(part, i), inside: layer.name });
      });
      await step(Math.min(CHUNK, layer.bytes.length - at));
    }
  }

  if (about) about.tools = whichTools(tools, marked, about);
  const found = [];
  for (const rule of rules) {
    const seen = [];
    const ok = rule.find.every(line => {
      const hits = ['text', 'exact', 'calls', 'libs'].flatMap(k => (line[k] || []).map(c => clues.get(`${k}:${c}`))).filter(x => x !== null);
      seen.push(...hits);
      return hits.length >= (line.need || 1);
    });
    const expected = ok && (rule.expected || []).find(e => e.text.some(t => clues.get('text:' + t)));
    if (ok) found.push({ rule, expected, seen: seen.filter((s, i) => !seen.some((t, k) => t.text.includes(s.text) && (t.text !== s.text || k < i))) });
  }
  return found;
}

// The tools that a program was made with: [{ rule, version, seen }]
function whichTools(tools, marked, { parts, exe }) {
  const sections = new Set(exe.sections.map(s => s.name));
  const out = tools.map((rule, i) => {
    const seen = [];
    const ok = rule.find.every(line => {
      const hits = [...(line.text || []).map(t => marked.get(`tool:${i}:${t}`)), ...(line.libs || []).map(l => { const real = hasLib(parts, l); return real && { text: real, at: -1, how: 'lib' }; }), ...(line.sections || []).map(s => sections.has(s) && { text: s, at: -1, how: 'section' })].filter(Boolean);
      seen.push(...hits);
      return hits.length >= (line.need || 1);
    });
    return ok && { rule, version: seen.find(s => s.version)?.version || '', seen: seen.slice(0, 4) };
  }).filter(Boolean);
  return out.filter(t => !t.rule.unless?.some(id => out.some(o => o.rule.id === id)));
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
    const cut = key.indexOf(':'), kind = key.slice(0, cut), clue = key.slice(kind === 'tool' ? key.indexOf(':', cut + 1) + 1 : cut + 1), exact = kind !== 'text', call = kind === 'calls';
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
        // The lists of Windows Update ask whether a setting is there. They do not change it.
        if (text[i + size] === 34 && latin1(text.subarray(i + size, i + size + 14)) === '" Comparison="') continue;
        if (hit(c.key, c.call ? c.clue : around(text, i, size), i, () => latin1(text.subarray(i, i + size + 80)).split('\n')[0]) === false) continue;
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
const showMarks = name => name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '[hidden mark]').replace(/\s{8,}/g, ' [long gap] ');
function nameTrick(name, packed = false) {
  if (/[\u202a-\u202e\u2066-\u2069]/.test(name)) return { ...NAME_TRICK, level: 'stop' };
  return isType(name, 'program', 'oddProgram', ...packed ? ['shortcut', 'shellScript', 'windowsScript'] : []) && isType(cutEnding(name), 'picture', 'media', 'document', 'office', 'oldOffice', 'archive') ? NAME_TRICK : null;
}
const NAME_TRICK = {
  id: 'fake-file-name', level: 'stop', title: 'Its name pretends to be another kind of file',
  why: 'It wants you to think it is a picture or a document, but it is a program.', normal: 'Almost no normal program does this.',
};
// Letters for maths, and Russian letters next to English ones. They look the same, but a search for the name does not find them.
const oddLetters = name => /[\u{1d400}-\u{1d7ff}]|[a-z][авеікмнорстухѕј]|[авеікмнорстухѕј][a-z]/iu.test(name);
const ODD_LETTERS = {
  id: 'look-alike-letters', level: 'careful', title: 'Its name is written with look-alike letters',
  why: 'Some letters in the name only look normal. That hides the name from people and tools that search for it.', normal: 'Almost no normal program does this.',
};
const FILLER = {
  id: 'empty-filler', level: 'careful', title: 'Made much bigger with empty data',
  why: 'Most of this file is empty. That can be a trick to make it too big for virus scanners.', normal: 'Rare. A program normally has no reason to be mostly empty.',
};
