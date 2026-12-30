// Finds the boxes in a file, opens them with the openers from boxes.js, and sorts what comes out:
// programs are read like the file itself, and everything else is searched as text. Nothing is ever run.
import { innoCalls, mediaEnd, openCab, openGzip, openInnoData, openInnoScript, openLzma, openMsi, openNetBundle, openNetResources, openNsis, openSeven, openUpx, openXz, openZip, openZlib, openZstd } from './boxes.js';
import { isType } from './file-types.js';
import { disorder, lastIndexOf, latin1, readExe, readHeaders, zText } from './reader.js';
import { Full, Sink } from './unpack.js';
import { unBrotli } from '../vendor/brotli.js';

const DEEP = 4; // a box in a box in a box in a box, and then it stops

/** Keeps the limits, so that a small file that unpacks to something huge can't freeze the page. */
export class Help {
  constructor({ out = 512 << 20, ms = 60000, pause = async () => {} } = {}) { this.left = out; this.most = out * 0.75; // the most for one packed piece
     this.until = Date.now() + ms; this.pause = pause; this.stopped = false; this.rest = Date.now();
    this.hand = out * 4; this.files = 30000; this.cut = false; } // the most to hand on in all, counting bytes that are used twice
  get over() { if (this.left <= 0 || this.late) this.stopped = true; return this.stopped; }
  /** Out of time, or far too many files. Then nothing more is read. Without room to unpack, what is already unpacked still gets read. */
  get late() { return this.hand < 0 || this.files < 0 || Date.now() > this.until; }
  /** Counts one file that goes on to be read. */
  use(n) { this.hand -= n; this.files--; }
  /** Lets the page draw, at most every 30 milliseconds. */
  async breathe() { if (Date.now() - this.rest > 30) { await this.pause(); this.rest = Date.now(); } }
  /** Runs one unpacker. Gives { bytes, end, part }, or null if it failed. end is the place that it reached, and part says that there was more.
   * With keep, what came out before a mistake still counts. size is how much must come out, if that is known. */
  async unpack(start, keep = false, size = 0) {
    if (this.over) return null;
    const sink = new Sink(Math.min(this.most, this.left));
    let end = 0, part = false;
    sink.expect(size);
    try {
      const work = start(sink);
      let step = work.next();
      while (!step.done) {
        if (step.value) end = step.value;
        if (this.over) throw new Full('too slow');
        await this.breathe();
        step = work.next();
      }
      end = step.value;
    } catch (e) {
      if (!(e instanceof Full) && !keep) return null;
      part = true;
      if (e instanceof Full) this.cut = true;
    }
    if (part && !sink.n) return null;
    this.left -= sink.n;
    if (part) this.stopped ||= this.left <= 0;
    return { bytes: sink.b.length > sink.n * 1.2 + (1 << 20) ? sink.done.slice() : sink.done, end, part };
  }
}

const FIRST = new Uint8Array(256); // the first letters of all the marks below
for (const c of '\x1f\x28\x37\x49\x4d\x4f\x50\x52\x55\x5d\x66\x77\x78\x7a\x89\x8b\xd0\xef\xfd\xff') FIRST[c.charCodeAt(0)] = 1;
const MEDIA = { 0x89: 0x50, 0xff: 0xd8, 0x4f: 0x67, 0x52: 0x49, 0x77: 0x4f, 0x49: 0x44, 0x66: 0x74 }; // first two letters of pictures, sound and fonts

// Says which box may start here, if any
function boxAt(b, i, exe, steps) {
  const next = (...want) => want.every((c, k) => b[i + 1 + k] === c);
  switch (b[i]) {
    case 0x78: return (b[i + 1] === 0x9c || b[i + 1] === 0xda || b[i + 1] === 0x01 || b[i + 1] === 0x5e) && (b[i + 2] & 6) !== 6 && openZlib;
    case 0x1f: return next(0x8b, 8) && !(b[i + 3] & 0xe0) && openGzip;
    case 0x28: return next(0xb5, 0x2f, 0xfd) && openZstd;
    case 0xfd: return next(0x37, 0x7a, 0x58, 0x5a, 0) && openXz;
    case 0x50: return next(0x4b, 3, 4) && openZip;
    case 0x37: return next(0x7a, 0xbc, 0xaf, 0x27, 0x1c) && openSeven;
    case 0x5d: return next(0, 0) && !b[i + 4] !== !b[i + 3] && (!b[i + 9] || b[i + 5] === 0xff && b[i + 12] === 0xff) && openLzma;
    case 0x4d: return next(0x53, 0x43, 0x46) ? openCab : next(0x5a) && (i > 0 || !exe) && openProgram;
    case 0xef: return next(0xbe, 0xad, 0xde, 0x4e, 0x75, 0x6c, 0x6c, 0x73, 0x6f, 0x66, 0x74) && ((b, at, help) => openNsis(b, at - 4, help));
    case 0xd0: return next(0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1) && openMsi;
    case 0x7a: return next(0x6c, 0x62, 0x1a) && openInnoData;
    case 0x49: if (next(0x6e, 0x6e, 0x6f, 0x20, 0x53, 0x65, 0x74, 0x75, 0x70, 0x20, 0x53, 0x65, 0x74, 0x75, 0x70, 0x20, 0x44, 0x61, 0x74, 0x61, 0x20, 0x28)) return openInnoScript; break;
    case 0x55: return exe && next(0x50, 0x58, 0x21) && openUpx;
    case 0x8b: return exe && next(0x12, 0x02, 0xb9) && ((b, at, help) => openNetBundle(b, help));
  }
  const end = MEDIA[b[i]] === b[i + 1] ? mediaEnd(b, i, steps) : 0;
  return end && (() => ({ by: 'media', end, files: [] }));
}

// A whole program that is stored inside as it is, or changed the way Inno Setup does it
function openProgram(b, at, help, inno) {
  const top = inno ? innoCalls(b.slice(at, at + 4096)) : b.subarray(at), pe = top[0x3c] | top[0x3d] << 8;
  if (top[0x3e] || top[0x3f] || pe < 0x40 || top[pe] !== 0x50 || top[pe + 1] !== 0x45 || top[pe + 2] || top[pe + 3]) return null;
  try {
    const { end, signature: [from, size] } = readHeaders(top), all = Math.min(from >= end - 1024 && from < end + 4096 ? from + size : end, b.length - at);
    if (end <= pe || at + end > b.length) return null;
    return { by: 'program', end: at + all, files: [{ name: '', bytes: inno ? innoCalls(b.slice(at, at + all)) : b.subarray(at, at + all) }] };
  } catch { return null; }
}

// Apps made with Rust, like Tauri ones, hold a list of (place of a name, its length, place of the data, its length).
// The data is often packed with Brotli, which has no mark of its own.
async function openAssets(b, exe, help) {
  if (!exe.wide) return [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), found = new Map();
  const place = i => { const n = v.getUint32(i, true) + v.getUint32(i + 4, true) * 2 ** 32 - exe.base; return n > 0 && n < 0x7fffffff ? exe.where(n) : -1; };
  for (const s of exe.sections) {
    if (s.code) continue;
    for (let i = s.at + (-s.at & 7), end = Math.min(s.at + s.size, b.length) - 32; i < end; i += 8) {
      const n = v.getUint32(i + 8, true), size = v.getUint32(i + 24, true);
      if (n < 3 || n > 200 || size < 24 || v.getUint32(i + 12, true) || v.getUint32(i + 28, true)) continue;
      const name = place(i), at = place(i + 16);
      if (name < 0 || at < 0 || name + n > b.length || at + size > b.length || !/^\/?[\w@.()[\]~+ -]+(\/[\w@.()[\]~+ -]+)*\.\w{1,11}$/.test(latin1(b.subarray(name, name + n)))) continue;
      found.set(at, { at, end: at + size, name: latin1(b.subarray(name, name + n)).replace(/^\//, '') });
    }
  }
  const boxes = [];
  for (const { at, end, name } of found.values()) {
    if (help.over) break;
    const data = b.subarray(at, end), start = data.subarray(0, 512);
    if (start.every(c => c >= 9 && c < 127) || mediaEnd(data, 0)) continue; // not packed
    const got = await help.unpack(function* (sink) { unBrotli(data, sink); return end; }); // eslint-disable-line require-yield
    if (got && !got.part) boxes.push({ by: 'Brotli', at, end, files: [{ name, bytes: got.bytes, own: true }] });
  }
  return boxes;
}

async function findBoxes(b, exe, known, help, inno) {
  const boxes = [...known];
  if (exe) {
    for (const open of [openNetResources, openAssets]) try { boxes.push(...await open(b, exe, help)); } catch { /* a strange list: the text search still works */ }
  }
  const apart = [...boxes], steps = { left: 2e7 }; // boxes that are not in a row with the others
  for (let i = exe ? 64 : 0, n = 0; i + 16 < b.length; i++) {
    if (!FIRST[b[i]]) continue;
    const open = boxAt(b, i, exe, steps);
    if (!open) continue;
    const covered = apart.find(x => x.at <= i && i < x.end);
    if (covered) { i = covered.end - 1; continue; }
    if (!(++n & 63)) await help.breathe();
    if (help.late) break;
    let box = null;
    try { box = await open(b, i, help, inno); } catch { /* a broken one: its bytes count as not read */ }
    if (!box || !(box.end > i)) continue; // it only looked like one
    boxes.push({ at: i, ...box });
    help.use(0);
    if (box.at === undefined) i = Math.max(i, box.end - 1); else apart.push(box);
  }
  return boxes;
}

const TOGETHER = /^(ZIP|7-Zip|CAB|MSI|NSIS|Inno Setup)$/; // boxes with many files. What comes out of the others is a part of the program itself

/** Opens the boxes in b. exe is the program that b holds, or null. Its lists get everything that was found.
 * Gives { ranges: [{ at, end, kind, unread }], unread }: which parts were opened, and how many bytes nobody can read. */
export async function lookInside(b, exe, known, help, depth, path, to = exe, group = exe, inno = false) {
  const boxes = await findBoxes(b, exe, known, help, inno), ranges = [];
  let n = 0;
  for (const box of boxes) {
    const range = { at: box.at, end: Math.min(box.end, b.length), kind: box.by === 'media' ? 'media' : 'opened', unread: 0 };
    ranges.push(range);
    if (box.by === 'media') continue;
    if (box.by === 'UPX') for (const [name, at] of box.calls) exe.calls.set(name, at);
    if (box.closed || box.locked && !box.files.length) range.unread = 1;
    let into = group;
    if (TOGETHER.test(box.by) || box.by === '.NET' && box.files.length > 1) to.groups.push(into = { layers: [] });
    let all = 0, dark = 0;
    for (const f of box.files) {
      const size = f.missing || f.bytes.length;
      all += size;
      const skip = f.missing || f.locked || help.late, named = f.name || !skip && (box.by === 'UPX' ? 'the unpacked code' : ownName(f)) || `${box.by === 'program' ? 'program' : 'packed part'} ${++n}`;
      const name = [path, named].filter(Boolean).join(' › ');
      to.files?.push({ name, bytes: f.bytes, closed: f.password ? 'password' : skip ? 'locked' : '' }); // only archives keep this list
      if (skip) { dark += size; continue; }
      help.use(size);
      dark += await sortOut({ ...f, name }, box, to, into, help, depth + 1);
      await help.breathe();
    }
    if (all) range.unread = dark / all;
    if (box.lost) range.unread = Math.max(range.unread, box.lost / (range.end - range.at));
    if (box.by !== 'program') to.opened.push({ by: box.by, files: box.files.filter(f => !f.missing && !f.locked).length, locked: box.files.length - box.files.filter(f => !f.missing && !f.locked).length });
  }
  return { ranges, unread: noise(b, ranges) };
}

// Decides what one file from a box is, and gives the number of its bytes that nobody can read
async function sortOut(f, box, to, group, help, depth) {
  const b = f.bytes;
  if (b[0] === 0x4d && b[1] === 0x5a && depth <= DEEP && box.by !== 'UPX' && !f.mixed) {
    try {
      const exe = await readExe(b, help, depth, f.name);
      to.programs.push({ name: f.name, exe }, ...exe.programs);
      to.groups.push(...exe.groups);
      return exe.unread * b.length;
    } catch (e) { if (!e.why) throw e; }
  }
  if (mediaEnd(b, 0) >= b.length * 0.9) return 0;
  if (depth > DEEP || f.own) { group.layers.push({ name: f.name, bytes: b, script: isCode(f.name) }); return f.own ? 0 : noise(b, []); }
  const { ranges, unread } = await lookInside(b, null, [], help, depth, f.name, to, group, f.mixed);
  // The programs that were found in it are read on their own, so only the rest is text
  let at = 0;
  for (const r of ranges.filter(r => r.end - r.at > 256).sort((x, y) => x.at - y.at)) { if (r.at > at) group.layers.push({ name: f.name, bytes: b.subarray(at, r.at), script: isCode(f.name) }); at = Math.max(at, r.end); }
  if (at < b.length) group.layers.push({ name: f.name, bytes: b.subarray(at), script: isCode(f.name) });
  return unread;
}

// The name that a program gives itself, for the ones that were stored without one
function ownName({ bytes: b, mixed }) {
  if (mixed || b[0] !== 0x4d || b[1] !== 0x5a) return '';
  const key = [...'OriginalFilename'].join('\0'), at = lastIndexOf(b, key);
  if (at < 0) return '';
  const name = zText(b.subarray(at + 34, at + 160).filter((c, i) => !(i & 1)).subarray(b[at + 34] ? 0 : 1), 0, 60);
  return /^\w[\w .()-]*$/.test(name) && isType(name, 'program', 'programPart') ? name : '';
}

const isCode = name => isType(name, 'shellScript', 'windowsScript', 'appCode', 'packedCode');

// How many bytes look like packed or locked data and were not opened
function noise(b, ranges) {
  const look = 4096, step = Math.max(look, Math.min(65536, Math.floor(b.length / 4096)));
  const sorted = [...ranges].sort((x, y) => x.at - y.at);
  let sum = 0, k = 0;
  for (const r of sorted) sum += (r.end - r.at) * r.unread;
  for (let at = 0; at + look <= b.length; at += step) {
    while (k < sorted.length && sorted[k].end <= at + look / 2) k++;
    if (k < sorted.length && sorted[k].at <= at + look / 2) continue;
    if (disorder(b, at, look) > 7.85) sum += step;
  }
  return Math.min(sum, b.length);
}
