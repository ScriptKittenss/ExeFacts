// Opens a Windows program (.exe) as plain bytes and lists what is inside.
// Nothing here ever runs the program. Parts of this come from patchspy (loader.py).

import { Help, lookInside } from './open.js';
import { inflate } from './unpack.js';
import { lockOf, unpacksItself } from './locks.js';

const INSTALLERS = [
  ['Inno Setup Setup Data', 'Inno Setup'], ['wextract.pdb', 'IExpress'], ['.wixburn', 'WiX'],
  ['InstallShield Setup', 'InstallShield'],
];
// Boxes that installers and wrapped Java programs glue to the end of the .exe
const GLUED = [['NullsoftInst', 'NSIS'], ['7z\xbc\xaf\x27\x1c', '7-Zip'], ['Rar!\x1a\x07', 'WinRAR'], ['PK\x03\x04', 'ZIP']];
const SCRAMBLED_NET = [/ConfusedByAttribute/, /DotfuscatorAttribute/, /^SmartAssembly/,
  /^\.NET Reactor/, /BabelObfuscatorAttribute/, /ObfuscatedByGoliath/];

export class NotAnExe extends Error {
  constructor(why) { super(why); this.why = why; }
}

/** Reads a program, and opens what is packed inside it. depth says how many boxes deep it was found. */
export async function readExe(bytes, help = new Help(), depth = 0, path = '') {
  if (!bytes.length) throw new NotAnExe('empty');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new NotAnExe('zip');
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new NotAnExe('type');
  let exe;
  try { exe = readHeaders(bytes); } catch { throw new NotAnExe('broken'); }
  exe.size = bytes.length;
  exe.layers = [{ name: path, bytes }]; // its own bytes, and scripts and data that belong to it
  exe.groups = []; // files that were packed next to each other: [{ layers }]
  exe.programs = []; // programs inside it: [{ name, exe }]
  exe.opened = []; // [{ by, files }]
  exe.made = exe.names.size ? 'dotnet' : 'normal';
  exe.blind = null; // why we cannot see inside, if we cannot

  const python = await openPython(bytes, help);
  if (python) { exe.made = 'python'; exe.python = python.version; }
  const inside = await lookInside(bytes, exe, python ? [python] : [], help, depth, path);
  exe.ranges = inside.ranges;
  exe.unread = inside.unread / bytes.length; // the share that nobody can read here
  exe.full = help.over || help.cut; // there was more than the limits allow

  const opened = by => exe.opened.some(o => (o.by === by || /^(CAB|MSI)$/.test(o.by) && /WiX|IExpress|InstallShield/.test(by)) && o.files), some = exe.full && exe.programs.length > 0;
  const packer = opened('UPX') ? null : lockOf(bytes, exe);
  const glued = bytes.subarray(Math.max(...exe.sections.map(s => s.at + s.size), 0));
  const installer = python ? null : INSTALLERS.find(([mark]) => indexOf(bytes, mark) >= 0) ||
    (glued.length > 4096 && GLUED.find(([mark]) => indexOf(glued.subarray(0, 1 << 20), mark) >= 0));
  const code = exe.sections.filter(s => s.code && s.size >= 16384);
  if (exe.sections.some(s => s.at + s.size > bytes.length + 512)) exe.blind = { why: 'cut', by: '' };
  else if (python?.locked) exe.blind = { why: 'scrambled', by: 'Python' };
  else if (packer) exe.blind = { why: packer.maybe ? 'likely' : / Box$/.test(packer.by) ? 'boxed' : 'packed', by: packer.by };
  else if ([...exe.names.keys()].some(n => SCRAMBLED_NET.some(re => re.test(n)))) exe.blind = { why: 'scrambled', by: '.NET' };
  else if (indexOf(bytes, 'AU3!EA0') >= 0) exe.blind = { why: 'script', by: 'AutoIt' };
  else if (installer && !opened(installer[1]) && (exe.unread > 1 / 3 || glued.length > 4096 && (exe.unread > 0.1 || !exe.opened.length))) exe.blind = { why: /ZIP|Rar|7-Zip/i.test(installer[1]) ? 'attached' : 'installer', by: installer[1] };
  else if (!opened('UPX') && unpacksItself(bytes, exe)) exe.blind = { why: 'wrapped', by: '' };
  else if (!opened('UPX') && code.some(s => hiddenShare(bytes.subarray(s.at, s.at + s.size)) > 0.7) || exe.unread >= 2 / 3 && !some) exe.blind = { why: 'hidden', by: '' };
  if (exe.blind && depth && help.over) exe.blind = { why: 'limit', by: '' };
  exe.dark = exe.blind ? Math.max(exe.unread, 0.67) : exe.unread; // for the file around it
  if (!depth) exe.map = drawMap(bytes, exe.ranges);
  return exe;
}

export function readHeaders(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pe = v.getUint32(0x3c, true);
  if (v.getUint32(pe, true) !== 0x4550) throw new Error('no PE header');
  const machine = v.getUint16(pe + 4, true), count = v.getUint16(pe + 6, true);
  const opt = pe + 24, wide = v.getUint16(opt, true) === 0x20b;
  const dirs = opt + (wide ? 112 : 96), dirCount = v.getUint32(dirs - 4, true);
  const table = opt + v.getUint16(pe + 20, true);
  const sections = [];
  for (let i = 0; i < Math.min(count, 96); i++) {
    const s = table + i * 40;
    sections.push({
      name: zText(bytes, s, 8), rva: v.getUint32(s + 12, true), vsize: v.getUint32(s + 8, true),
      size: v.getUint32(s + 16, true), at: v.getUint32(s + 20, true),
      code: !!(v.getUint32(s + 36, true) & 0x20000000), writes: !!(v.getUint32(s + 36, true) & 0x80000000),
    });
  }
  const where = rva => { // address in memory -> place in the file
    const s = sections.find(s => rva >= s.rva && rva < s.rva + Math.max(s.size, s.vsize));
    return s && rva - s.rva < s.size ? s.at + rva - s.rva : -1;
  };
  const dir = i => i < dirCount ? [v.getUint32(dirs + i * 8, true), v.getUint32(dirs + i * 8 + 4, true)] : [0, 0];

  const calls = new Map(), libs = new Map(), names = new Map(); // each one: name -> place in the file
  let left = 200000; // names to read in all
  const thunks = rva => {
    let at = where(rva);
    for (let n = 0; at >= 0 && n < 20000 && left-- > 0 && at + 8 <= bytes.length; n++, at += wide ? 8 : 4) {
      const lo = v.getUint32(at, true), hi = wide ? v.getUint32(at + 4, true) : lo;
      if (!lo && !hi) return;
      if (hi & 0x80000000) continue; // imported by number, it has no name
      const name = where(lo);
      if (name >= 0) calls.set(zText(bytes, name + 2, 200), name + 2);
    }
  };
  const lists = [[dir(1)[0], 20, 12, 0, 16], [dir(13)[0], 32, 4, 16, 12]]; // normal and delayed imports
  for (const [rva, step, nameAt, lookup, slots] of lists) {
    let at = rva ? where(rva) : -1;
    for (let n = 0; at >= 0 && n < 2000 && at + step <= bytes.length; n++, at += step) {
      const lib = v.getUint32(at + nameAt, true);
      if (!lib) break;
      if (where(lib) >= 0) libs.set(zText(bytes, where(lib), 200).toLowerCase(), where(lib));
      thunks(v.getUint32(at + lookup, true) || v.getUint32(at + slots, true));
    }
  }
  // .NET programs keep their names in a table of their own
  const net = dir(14)[0] ? where(dir(14)[0]) : -1;
  if (net >= 0) {
    try {
      const meta = where(v.getUint32(net + 8, true));
      let at = meta + 16 + v.getUint32(meta + 12, true);
      const streams = v.getUint16(at + 2, true);
      at += 4;
      for (let i = 0; i < Math.min(streams, 16); i++) {
        const name = zText(bytes, at + 8, 32);
        if (name === '#Strings') {
          const from = meta + v.getUint32(at, true), size = v.getUint32(at + 4, true);
          let place = from;
          for (const n of latin1(bytes.subarray(from, from + size)).split('\0')) { if (n) names.set(n, place); place += n.length + 1; }
        }
        at += 8 + ((name.length + 4) & ~3);
      }
    } catch { /* damaged table: the text search still works */ }
    names.set('(.NET)', net);
  }
  const mine = net >= 0 && net + 32 <= bytes.length ? v.getUint32(net + 24, true) : 0; // where a .NET program keeps its resources
  const entry = v.getUint32(opt + 16, true);
  return {
    start: entry ? where(entry) : -1, where, dir, wide, base: wide ? v.getUint32(opt + 24, true) + v.getUint32(opt + 28, true) * 2 ** 32 : v.getUint32(opt + 28, true),
    end: Math.max(0, ...sections.map(s => s.at + s.size)), signature: dir(4),
    net: mine && where(mine) >= 0 ? { at: where(mine), size: v.getUint32(net + 28, true) } : null,
    library: !!(v.getUint16(pe + 22, true) & 0x2000),
    arch: { 0x8664: '64-bit', 0x14c: '32-bit', 0xaa64: 'ARM' }[machine] || '?',
    sections, calls, libs, names, signed: dir(4)[1] > 0,
  };
}

// Many game "mods" are Python scripts packed into an .exe with PyInstaller.
// That box is not locked, so we can open it and read the script's text.
async function openPython(bytes, help) {
  const mark = lastIndexOf(bytes, 'MEI\x0c\x0b\x0a\x0b\x0e');
  if (mark < 0 || mark + 88 > bytes.length) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = mark + 88 - v.getUint32(mark + 8);
  const files = [], later = [], number = v.getUint32(mark + 20); // 38, 308 or 311
  const open = async (raw, packed) => packed ? (await help.unpack(sink => inflate(raw, 2, sink)))?.bytes : raw;
  let scripts = 0, failed = 0, entries = 0, locked = false;
  try {
    let at = start + v.getUint32(mark + 12);
    const end = at + v.getUint32(mark + 16);
    while (at < end && !help.over) {
      const step = v.getUint32(at), kind = String.fromCharCode(bytes[at + 17]), packed = bytes[at + 16];
      const name = zText(bytes, at + 18, Math.min(step - 18, 500));
      if (++entries > 50000) { failed++; break; }
      if (!(entries & 255)) await help.breathe();
      const from = start + v.getUint32(at + 4);
      const raw = bytes.subarray(from, from + v.getUint32(at + 8));
      if (/pyarmor/i.test(name)) locked = true;
      if (kind === 's' && !/^(pyiboot01_bootstrap|pyi_rth_\w+|pyimod\d\d_\w+)$/.test(name)) {
        const text = await open(raw, packed);
        text ? files.push({ name: name + '.py', bytes: text, own: true, script: true }) && scripts++ : failed++;
      } else if (kind === 'z' || kind === 'Z') {
        const box = await open(raw, packed);
        for (const m of box ? listPyz(box) : []) {
          if (help.over) break;
          if (/pyarmor/i.test(m.name)) locked = true;
          const text = await open(box.subarray(m.at, m.at + m.size), true);
          text ? files.push({ name: m.name.replaceAll('.', '/') + '.py', bytes: text, own: true }) && scripts++ : failed++;
        }
      } else if (/[bBxd]/.test(kind) && raw.length > 64) later.push({ name, raw, packed });
      if (step < 18) break;
      at += step;
    }
  } catch { failed++; }
  if (files.some(f => indexOf(f.bytes, '__pyarmor__') >= 0)) locked = true;
  // The libraries and other files, small ones first in case the limit is reached
  for (const { name, raw, packed } of later.sort((a, b) => a.raw.length - b.raw.length)) {
    const data = help.over ? null : await open(raw, packed);
    files.push(data ? { name, bytes: data } : { name, bytes: raw, locked: true });
  }
  return { by: 'PyInstaller', version: number > 200 ? `${Math.floor(number / 100)}.${number % 100}` : number > 20 ? `${Math.floor(number / 10)}.${number % 10}` : '', at: Math.max(0, start), end: mark + 88, files, locked: locked || !help.over && (!scripts || failed > scripts) };
}

function listPyz(box) {
  const v = new DataView(box.buffer, box.byteOffset, box.byteLength);
  let at = v.getUint32(8);
  const refs = [];
  const read = () => { // Python's own "marshal" format, only the few kinds a PYZ list uses
    const code = box[at++], kind = String.fromCharCode(code & 0x7f);
    const slot = code & 0x80 ? refs.push(null) - 1 : -1;
    const u32 = () => (at += 4, v.getUint32(at - 4, true));
    const many = n => { const a = []; if (slot >= 0) refs[slot] = a; while (n-- > 0) a.push(read()); return a; };
    const text = n => (at += n, latin1(box.subarray(at - n, at)));
    let out = null;
    if (kind === '[' || kind === '(') out = many(u32());
    else if (kind === ')') out = many(box[at++]);
    else if (kind === '{') { out = []; while (box[at] !== 0x30) out.push([read(), read()]); at++; }
    else if (kind === 'i') out = u32();
    else if (kind === 'z' || kind === 'Z') out = text(box[at++]);
    else if ('aAutsT'.includes(kind) && kind !== 'T') out = text(u32());
    else if (kind === 'r') return refs[u32()];
    else if (!'NTF'.includes(kind)) throw new Error('unknown marshal kind');
    if (slot >= 0) refs[slot] = out;
    return out;
  };
  return read().map(([name, [, from, size]]) => ({ name, at: from, size }));
}

// Packed or locked data looks like pure noise. This is the share of the file that does.
function hiddenShare(bytes) {
  const block = 65536, look = 4096;
  let noisy = 0, all = 0;
  for (let at = 0; at + look <= bytes.length; at += block, all++) if (disorder(bytes, at, look) > 7.85) noisy++;
  return all ? noisy / all : 0;
}

// How mixed the bytes are, from 0 (all the same) to 8 (pure noise). Also known as entropy.
export function disorder(bytes, at, look) {
  const seen = new Uint32Array(256);
  for (let i = at; i < at + look; i++) seen[bytes[i]]++;
  let bits = 0;
  for (const n of seen) if (n) bits -= n / look * Math.log2(n / look);
  return bits;
}

// Cuts the file into up to 120 pieces, start to end, for the picture on the page.
export function drawMap(bytes, ranges) {
  const pieces = Math.max(1, Math.min(120, Math.floor(bytes.length / 2048))), step = bytes.length / pieces;
  return Array.from({ length: pieces }, (_, i) => {
    const look = Math.min(4096, Math.floor(step)), from = Math.floor(i * step), level = disorder(bytes, from, look), middle = from + step / 2;
    const range = ranges.find(r => r.at <= middle && middle < r.end);
    return { level: level / 8, packed: look >= 2048 && level > (look < 4096 ? 7.8 : 7.85), kind: range && middle < range.at + (range.end - range.at) * (1 - range.unread) ? range.kind : '' };
  });
}

export function latin1(bytes) { return new TextDecoder('latin1').decode(bytes); }

export function zText(bytes, at, max) {
  let end = at;
  while (end < at + max && bytes[end]) end++;
  return latin1(bytes.subarray(at, end)).replace(/[^\x20-\x7e]/g, '?');
}

export function indexOf(bytes, text) {
  const first = text.charCodeAt(0);
  next: for (let at = bytes.indexOf(first); at >= 0; at = bytes.indexOf(first, at + 1)) {
    for (let i = 1; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) continue next;
    return at;
  }
  return -1;
}

export function lastIndexOf(bytes, text) {
  const first = text.charCodeAt(0);
  next: for (let at = bytes.lastIndexOf(first); at >= 0; at = at ? bytes.lastIndexOf(first, at - 1) : -1) {
    for (let i = 1; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) continue next;
    return at;
  }
  return -1;
}
