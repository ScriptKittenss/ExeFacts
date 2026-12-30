// Archives, like a downloaded ZIP. A person opens the files in it one by one, so each program, shortcut and script gets its own answer.
import { BUILT_IN, readCommand } from './command.js';
import { isType, lastPart } from './file-types.js';
import { archiveKind, closedKind } from './kinds.js';
import { lookInside } from './open.js';
import { drawMap, lastIndexOf } from './reader.js';
import { judgeShortcut, readAddress, readShortcut } from './shortcut.js';

const PIECE = 100000, LONGEST = PIECE * 4; // characters in a script that are checked at once, and in all
const isLong = text => text.length > 3000 || text.split('\n').filter(l => /^\s*[^\s#:]/.test(l)).length > 12; // the signs are made for commands that people paste. In a longer script, words come together that have nothing to do with each other
const FEW = 5; // this many code files could still be meant to be opened by hand

/** Opens an archive. It looks like a program to the rest of the page, with .archive set, and .files with everything that was in it. */
export async function readArchive(bytes, kind, help) {
  const box = { archive: kind, size: bytes.length, layers: [], groups: [], programs: [], opened: [], files: [], calls: new Map(), names: new Map(), libs: new Map(), made: 'normal', library: false, arch: '', signed: false, blind: null };
  const inside = await lookInside(bytes, null, [], help, 0, '', box);
  box.unread = Math.min(1, inside.unread / bytes.length);
  box.full = help.over || help.cut;
  box.map = drawMap(bytes, inside.ranges);
  // Files next to each other in an archive have nothing to do with each other, so their signs must not add up.
  // Only code counts: a guide that talks about a sign is no sign.
  const own = new Set(box.files.map(f => f.name));
  box.groups = box.groups.flatMap(g => g.layers.every(l => !own.has(l.name)) ? [g] : g.layers.filter(l => !own.has(l.name) || isType(l.name, 'shellScript', 'windowsScript', 'appCode', 'packedCode')).map(l => ({ layers: [l], code: true })));
  // A whole ZIP ends with a list of its files
  box.cut = kind === 'ZIP' && lastIndexOf(bytes.subarray(-70000), 'PK\x05\x06') < 0;
  if (box.files.length && box.files.every(f => f.closed)) box.blind = { why: box.files.some(f => f.closed === 'password') ? 'password' : box.full ? 'limit' : 'locked', by: '' };
  else if (!box.files.length && bytes.length > 22 && !box.full) box.blind = { why: box.cut ? 'cut' : kind === '7-Zip' ? 'password' : 'broken', by: '' }; // 22 bytes is a ZIP with nothing in it
  return box;
}

/** Checks the scripts and shortcuts in an archive, and names the files that can't be checked.
 * Gives { items: names of the files that can start something, found, shut, full, quiet }.
 * quiet: the code files of a whole project, where only strong signs count, because nobody opens those by hand. */
export async function checkFiles(box, rules, step) {
  const items = [], found = [], shut = [], programs = new Set(box.programs.map(p => p.name)), stop = Date.now() + 10000;
  const opened = new Set(box.files.flatMap(({ name }) => name.includes(' › ') ? [name.slice(0, name.lastIndexOf(' › '))] : []));
  const manyCode = box.files.filter(f => isType(f.name, 'appCode')).length > FEW;
  let full = false;
  if (box.cut && !box.blind) shut.push({ name: 'The end of it', why: 'cut', by: '' });
  for (const { name, bytes, closed } of box.files) {
    const shuts = (why, by = '') => { items.push(name); shut.push({ name, why, by }); };
    const starts = isType(name, 'program', 'oddProgram', 'programPart', 'shellScript', 'windowsScript', 'shortcut', 'windowsInstaller');
    if (programs.has(name)) { items.push(name); continue; }
    const other = closed || !bytes || box.archive === 'MSI' ? '' : closedKind(bytes, name);
    if (closed) { if (starts || closed === 'password') shuts(closed); continue; }
    if (other) { shuts('other', other); continue; }
    if (!closed && bytes.length > 22 && archiveKind(bytes, name) && !opened.has(name)) { shuts('locked'); continue; } // damaged, or too many boxes deep
    if (isType(name, 'program', 'programPart')) { shuts('broken'); continue; }
    if (isType(name, 'webShortcut')) {
      const to = readAddress(textOf(bytes));
      if (to && !/^(https?|steam):/i.test(to)) { items.push(name); found.push({ rule: ODD_ADDRESS, seen: [{ text: to.slice(0, 120), at: -1, inside: name }] }); }
      continue;
    }
    const link = isType(name, 'shortcut') && readShortcut(bytes);
    if (link === null) { shuts('broken'); continue; }
    if (!link && !isType(name, 'shellScript', 'windowsScript') && (manyCode || !isType(name, 'appCode'))) continue;
    items.push(name);
    const text = link ? link.script : textOf(bytes).replace(/^# SIG # Begin signature block[\s\S]*?^# SIG # End signature block/m, '');
    if (!text.trim()) continue;
    if (text.length > LONGEST) { shut.push({ name, why: 'long', by: '' }); continue; }
    if (Date.now() > stop) { full = true; continue; }
    await step();
    try {
      if (!link && isLong(text)) {
        const all = [];
        for (let at = 0; at < text.length; at += PIECE) all.push(...(await readCommand(text.slice(at, at + PIECE), rules)).found);
        found.push(...riskyParts({ found: all }, name));
        continue;
      }
      let r = await readCommand(text, rules);
      if (link) r = judgeShortcut(r, link.hides);
      if (r.blind) shut.push({ name, why: 'coded', by: '' });
      for (const f of r.found) found.push({ rule: f.rule, seen: f.seen.map(s => ({ text: s.text, at: -1, inside: name })) });
    } catch { shut.push({ name, why: 'broken', by: '' }); }
  }
  const quiet = new Set(manyCode ? box.files.map(f => f.name).filter(n => isType(n, 'appCode')) : []);
  return { items, found, shut, full, quiet };
}

export const textOf = bytes => new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes.subarray(0, LONGEST * 2 + 2));

/** What counts in a long script, or in one that is packed inside a program: only the strong signs, as one weaker sign. Two of them are strong again.
 * The tricks of BUILT_IN do not count, because in a long script they are often only a signature or a list of letters. */
export function riskyParts(result, name) {
  const titles = [...new Set(result.found.filter(f => f.rule.level === 'stop' && !BUILT_IN[f.rule.id]).map(f => f.rule.title))];
  return titles.length ? [{ rule: titles.length > 1 ? VERY_BAD_SCRIPT : BAD_SCRIPT, seen: titles.map(text => ({ text, at: -1, inside: name })) }] : [];
}

/** The worst answer for one file of the archive. */
export function fileAnswer(name, found, shut) {
  const mine = other => other === name || other.startsWith(name + ' › ');
  const levels = found.filter(f => f.seen.some(s => mine(s.inside))).map(f => f.rule.level);
  return levels.includes('stop') ? 'stop' : levels.includes('careful') ? 'careful' : shut.some(s => mine(s.name)) ? 'blind' : 'none';
}

/** The names that Windows shows for the files, without their folders. */
export const shownName = name => lastPart(name.split(' › ').pop());

const ODD_ADDRESS = {
  id: 'odd-web-shortcut', level: 'careful', title: 'A web shortcut that opens something else',
  why: 'It looks like a link to a website, but it opens a file or another program. It can start something from another computer.', normal: 'Shortcuts to a website or a Steam game do not do this.',
};
export const BAD_SCRIPT = {
  id: 'bad-script', level: 'careful', title: 'Has a script inside that does something risky',
  why: 'A script file in it does something that would get “Don’t run” in the command checker.', normal: 'Some tools for experts have scripts like this. A game or a mod should not.',
};
const VERY_BAD_SCRIPT = { ...BAD_SCRIPT, id: 'very-bad-script', level: 'stop', title: 'Has a script inside that does many risky things' };
