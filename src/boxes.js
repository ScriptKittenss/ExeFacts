// Boxes: the archives and packers that programs are put into. Each opener gets the bytes, the place where the box starts
// and a helper that unpacks with a limit (see open.js). It gives { by, end, files: [{ name, bytes }], locked }, or null when it is no such box.
// Nothing in a box is ever run.
import { disorder, indexOf, latin1, zText } from './reader.js';
import { lastPart } from './file-types.js';
import { bzip2, inflate, lzma2, Lzma, lzx, nrv } from './unpack.js';
import { unZstd } from '../vendor/zstd.js';

const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const wide16 = b => new TextDecoder('utf-16le').decode(b);
const adler = b => { let x = 1, y = 0; for (let i = 0; i < b.length;) { for (const end = Math.min(i + 3800, b.length); i < end; i++) y += x += b[i]; x %= 65521; y %= 65521; } return (y << 16 | x) >>> 0; };

/** LZMA with its settings in front, as most installers store it. */
function* lzmaAlone(src, at, end, sink, size = -1, skip = 5) { const box = new Lzma(sink); box.propsByte(src[at]); return yield* box.run(src, at + skip, end, size); }
const looksLzma = (b, i) => b[i] === 0x5d && !b[i + 1] && !b[i + 2] && b[i + 4] < 0x10 && !b[i + 5];

// ---- single packed pieces
export async function openZlib(b, at, help) {
  const got = await help.unpack(sink => inflate(b, at + 2, sink));
  if (!got || got.bytes.length < 32 || !got.part && view(b).getUint32(Math.min(got.end, b.length - 4)) !== adler(got.bytes)) return null;
  return { by: 'zlib', end: got.end + 4, files: [{ name: '', bytes: got.bytes }] };
}

export async function openGzip(b, at, help) {
  const flags = b[at + 3];
  let from = at + 10, name = '';
  if (flags & 4) from += 2 + b[from] + b[from + 1] * 256;
  if (flags & 8) { name = zText(b, from, 200); from += name.length + 1; }
  if (flags & 16) from += zText(b, from, 2000).length + 1;
  if (flags & 2) from += 2;
  const got = await help.unpack(sink => inflate(b, from, sink));
  if (!got || !got.bytes.length || !got.part && view(b).getUint32(got.end + 4, true) !== got.bytes.length) return null;
  return { by: 'gzip', end: got.end + 8, files: [{ name: lastPart(name), bytes: got.bytes }] };
}

export async function openZstd(b, at, help) {
  const got = await help.unpack(sink => unZstd(b.subarray(at), sink));
  return got?.bytes.length ? { by: 'Zstandard', end: at + got.end, files: [{ name: '', bytes: got.bytes }] } : null;
}

export async function openLzma(b, at, help) {
  const v = view(b), size = v.getUint32(at + 9, true) ? -1 : v.getUint32(at + 5, true);
  if (b[at + 13] || size > 1 << 30 || size >= 0 && size < 64) return null;
  const got = await help.unpack(sink => lzmaAlone(b, at, b.length, sink, size, 13));
  return got ? { by: 'LZMA', end: got.end, files: [{ name: '', bytes: got.bytes }] } : null;
}

export async function openXz(b, at, help) {
  let from = at + 12;
  const files = [];
  while (b[from] && !help.over) {
    const head = (b[from] + 1) * 4, flags = b[from + 1];
    let i = from + 2;
    const number = () => { for (let n = 0, f = 1; f < 2 ** 50; f *= 128) { const c = b[i++]; n += (c & 127) * f; if (c < 128) return n; } throw new Error('bad number'); };
    if (flags & 0x40) number();
    if (flags & 0x80) number();
    const filters = [];
    for (let n = (flags & 3) + 1; n--;) { const id = number(), size = number(); filters.push([id, b[i]]); i += size; }
    const got = await help.unpack(sink => lzma2(b, from + head, b.length, sink));
    if (!got) return files.length ? { by: 'XZ', end: from, files } : null;
    for (const [id, step] of filters) if (id === 4) unCall(got.bytes); else if (id === 3) unDelta(got.bytes, step + 1);
    files.push({ name: '', bytes: got.bytes });
    if (got.part) return { by: 'XZ', end: got.end, files };
    from = got.end + (-(got.end - at) & 3) + [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32][b[at + 7] & 15];
  }
  const foot = indexOf(b.subarray(from, from + 65536), 'YZ');
  return files.length ? { by: 'XZ', end: from + foot + 2, files } : null;
}

const zipName = (b, at, size, flags) => new TextDecoder(flags & 0x800 ? 'utf-8' : 'latin1').decode(b.subarray(at, at + size));

// ---- ZIP. It reads the entries one after another, so it also works when the list at the end is missing.
export async function openZip(b, at, help) {
  const v = view(b), files = [], start = at;
  let locked = 0;
  while (at + 30 < b.length && v.getUint32(at, true) === 0x04034b50) {
    const flags = v.getUint16(at + 6, true), how = v.getUint16(at + 8, true), nameSize = v.getUint16(at + 26, true), name = zipName(b, at + 30, nameSize, flags);
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    let packed = v.getUint32(at + 18, true), size = v.getUint32(at + 22, true), got = null;
    if (packed === 0xffffffff) { packed = v.getUint32(at + 30 + nameSize + 12, true); size = v.getUint32(at + 30 + nameSize + 4, true); }
    if (nameSize > 1000 || how > 99) break;
    const late = flags & 8 && !packed; // the sizes come after the data
    if (late && how !== 8) { const next = indexOf(b.subarray(from), 'PK\x07\x08'); if (next < 0) break; packed = next; size = -1; }
    if (from + packed > b.length) break;
    if (flags & 1) locked++;
    else if (how === 0) got = { bytes: b.subarray(from, from + packed), end: from + packed };
    else if (how === 8) got = await help.unpack(sink => inflate(b, from, sink));
    else if (how === 12) got = await help.unpack(sink => bzip2(b.subarray(from, from + packed), 0, sink));
    else if (how === 14) got = await help.unpack(sink => lzmaAlone(b, from + 4, from + packed, sink, size));
    else if (how === 93) got = await help.unpack(sink => unZstd(b.subarray(from, from + packed), sink));
    else if (how === 95) got = (await openXz(b, from, help))?.files[0] || null;
    if (got?.bytes.length) files.push({ name, place: at - start, bytes: got.bytes });
    else if (!got && packed) files.push({ name, place: at - start, bytes: b.subarray(from, from + packed), locked: true, password: !!(flags & 1) });
    if (late && how === 8) { if (!got || got.part) { at = Math.max(from, got?.end || 0); break; } at = got.end; } else at = from + packed;
    if (flags & 8) { if (v.getUint32(at, true) === 0x08074b50) at += 4; at += 12; if (v.getUint16(at, true) !== 0x4b50 && v.getUint16(at + 8, true) === 0x4b50) at += 8; }
    if (help.over) break;
  }
  // The list of files at the end belongs to the box too
  const byPlace = new Map(files.map(f => [f.place, f]));
  while (at + 46 < b.length && v.getUint32(at, true) === 0x02014b50) {
    // Windows goes by the name in this list, so a different one in front of the file is only decoration
    const size = v.getUint16(at + 28, true), file = byPlace.get(v.getUint32(at + 42, true));
    if (file && size) file.name = zipName(b, at + 46, size, v.getUint16(at + 8, true));
    at += 46 + size + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files.some(f => f.name) ? { by: 'ZIP', end: Math.max(at, start + 4), files, locked: locked > 0 } : null;
}

// ---- 7-Zip
export async function openSeven(b, at, help) {
  const v = view(b), base = at + 32, u64 = i => v.getUint32(i, true) + v.getUint32(i + 4, true) * 2 ** 32;
  const end = base + u64(at + 12) + u64(at + 20);
  if (b[at + 6] || end > b.length || end <= base) return null;
  let head = b.subarray(base + u64(at + 12), end), list, locked = false;
  const busy = new Set(); // a broken list can go round in circles
  const folder = async f => {
    busy.clear();
    const packs = f.packs.map(p => b.subarray(base + p.at, base + p.at + p.size));
    if (packs.some((p, i) => p.length !== f.packs[i].size)) return null;
    const outs = [];
    const input = async n => { // stream number n, counted over all the coders
      const bind = f.binds.find(x => x[0] === n);
      return bind ? output(bind[1]) : { bytes: packs[f.packed.indexOf(n)] };
    };
    const output = async n => outs[n] ||= await (async () => {
      if (busy.has(n) || !f.coders[n]) return null;
      busy.add(n);
      const c = f.coders[n], size = f.sizes[n], src = [];
      for (let i = 0; i < c.ins; i++) { const s = await input(c.first + i); if (!s?.bytes) return null; src.push(s.bytes); if (s.part) src.part = true; }
      const [s] = src, one = work => help.unpack(work, src.part, size);
      switch (c.id) {
        case '0': return { bytes: s, part: src.part };
        case '30101': return one(sink => lzmaAlone(join(c.props, s), 0, s.length + 5, sink, size));
        case '21': return one(sink => lzma2(s, 0, s.length, sink));
        case '40108': return one(sink => inflate(s, 0, sink));
        case '40202': return one(sink => bzip2(s, 0, sink));
        case '4f71101': return one(sink => unZstd(s, sink));
        case '3': { const o = s.slice(); unDelta(o, c.props[0] + 1); return { bytes: o, part: src.part }; }
        case '4': case '3030103': { const o = s.slice(); unCall(o); return { bytes: o, part: src.part }; }
        case '303011b': return one(sink => unCall2(src, size, sink));
        case '6f10701': locked = true; return null;
        default: return /^(0?[5-9a]|303)/.test(c.id) ? { bytes: s, part: src.part } : null; // code filters of other processors change nothing that is read here
      }
    })();
    return output(f.coders.findIndex((_, i) => !f.binds.some(x => x[1] === i)));
  };
  try {
    for (let i = 0; i < 4 && head[0] === 0x17; i++) {
      const [f] = sevenList(head, 1).folders, got = await folder(f);
      if (!got) return { by: '7-Zip', end, files: [], locked: true };
      head = got.bytes;
    }
    if (head[0] !== 1) return null;
    list = sevenList(head, 1);
  } catch { return null; }
  const files = [], names = list.names.filter((_, i) => !list.empty[i]);
  let n = 0;
  for (const f of list.folders) {
    const secret = f.coders.some(c => c.id === '6f10701'), got = help.over || secret ? null : await folder(f);
    locked ||= secret;
    let from = 0;
    for (const size of f.parts) {
      const name = names[n++] || '';
      if (got && from + size <= got.bytes.length) files.push({ name, bytes: got.bytes.subarray(from, from + size) });
      else files.push({ name, bytes: new Uint8Array(0), missing: size, password: secret });
      from += size;
    }
  }
  return { by: '7-Zip', end, files, locked };
}

function sevenList(h, at) {
  const number = () => { const first = h[at++]; let n = 0, mask = 0x80; for (let i = 0; i < 8; i++, mask >>= 1) { if (!(first & mask)) return n + (first & mask - 1) * 2 ** (8 * i); n += h[at++] * 2 ** (8 * i); } return n; };
  const bits = n => { const o = []; for (let i = 0, b = 0; i < n; i++) { if (!(i & 7)) b = h[at++]; o.push(!!(b & 0x80 >> (i & 7))); } return o; };
  const some = n => h[at++] ? Array(n).fill(true) : bits(n);
  let all = 0;
  const few = n => { if ((all += n) > 400000 || at > h.length) throw new Error('bad number'); return n; };
  const sums = n => { for (const s of some(n)) if (s) at += 4; };
  const out = { folders: [], names: [], empty: [] };
  let packAt = 0, packs = [];
  const streams = () => {
    for (let id; (id = number());) {
      if (id === 6) {
        packAt = number(); const n = few(number());
        for (let k; (k = number());) if (k === 9) packs = Array.from({ length: n }, number); else if (k === 10) sums(n);
      } else if (id === 7) {
        number(); const n = few(number()); at++;
        for (let i = 0; i < n; i++) {
          const f = { coders: [], binds: [], packed: [], sizes: [], packs: [] };
          let ins = 0, outs = 0;
          for (let c = few(number()); c--;) {
            const flag = h[at++], id = Array.from(h.subarray(at, at += flag & 15), x => x.toString(16).padStart(2, '0')).join('').replace(/^0+(?=.)/, '');
            const c = { id, first: ins, ins: 1, props: null };
            if (flag & 16) { c.ins = few(number()); if (number() !== 1) throw new Error('strange coder'); }
            if (flag & 32) { const n = number(); c.props = h.slice(at, at += n); }
            ins += c.ins; outs++; f.coders.push(c);
          }
          if (outs > 32 || ins > 32) throw new Error('strange folder');
          for (let b = outs - 1; b-- > 0;) f.binds.push([number(), number()]);
          const free = ins - f.binds.length;
          if (free === 1) f.packed = [Array.from({ length: ins }, (_, i) => i).find(i => !f.binds.some(x => x[0] === i))];
          else for (let i = 0; i < free; i++) f.packed.push(number());
          out.folders.push(f);
        }
        for (let k; (k = number());) if (k === 12) for (const f of out.folders) f.sizes = f.coders.map(number); else if (k === 10) sums(n);
        for (const f of out.folders) f.parts = [f.sizes[f.coders.findIndex((_, i) => !f.binds.some(x => x[1] === i))]];
      } else if (id === 8) {
        let k = number();
        const counts = out.folders.map(() => 1);
        if (k === 13) { out.folders.forEach((_, i) => { counts[i] = few(number()); }); k = number(); }
        out.folders.forEach((f, i) => { const all = f.parts[0]; let left = all; f.parts = []; for (let n = counts[i]; n > 0; n--) { const s = n > 1 && k === 9 ? number() : left; f.parts.push(s); left -= s; } });
        if (k === 9) k = number();
        while (k) { if (k === 10) sums(out.folders.reduce((n, f) => n + (f.parts.length === 1 && counts.length ? 1 : f.parts.length), 0)); k = number(); if (at > h.length) throw new Error('cut'); }
      }
      if (at > h.length) throw new Error('cut');
    }
    let from = packAt, p = 0;
    for (const f of out.folders) for (let i = 0; i < f.packed.length; i++) { const size = packs[p++]; f.packs.push({ at: from, size }); from += size; }
  };
  if (h[0] === 0x17) { streams(); return out; }
  for (let id; (id = number());) {
    if (id === 4) streams();
    else if (id === 5) {
      const n = few(number());
      for (let k; (k = number());) {
        const next = number() + at;
        if (k === 14) out.empty = bits(n);
        else if (k === 17 && !h[at]) out.names = wide16(h.subarray(at + 1, next)).split('\0').slice(0, n);
        at = next;
      }
    } else if (id === 2) { while (number()) { const n = number(); at += n; } } else break;
  }
  return out;
}

const join = (...parts) => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };

// Some archives change the bytes of program code first, because it packs better. These three put them back.
function unDelta(b, step) { for (let i = step; i < b.length; i++) b[i] += b[i - step]; }

function unCall(b) {
  const allowed = [1, 1, 1, 0, 1, 0, 0, 0], shift = [0, 1, 2, 2, 3, 3, 3, 3], edge = x => x === 0 || x === 0xff;
  let mask = 0, last = -1;
  for (let i = 0; i + 4 < b.length;) {
    if ((b[i] & 0xfe) !== 0xe8) { i++; continue; }
    const gap = i - last;
    last = i;
    if (gap > 3) mask = 0;
    else {
      mask = mask << gap - 1 & 7;
      if (mask && (!allowed[mask] || edge(b[i + 4 - shift[mask]]))) { mask = mask << 1 & 7 | 1; i++; continue; }
    }
    if (!edge(b[i + 4])) { mask = mask << 1 & 7 | 1; i++; continue; }
    let from = b[i + 1] | b[i + 2] << 8 | b[i + 3] << 16 | b[i + 4] << 24, to;
    for (;;) {
      to = from - (i + 5) | 0;
      if (!mask) break;
      const n = shift[mask] * 8;
      if (!edge(to >>> 24 - n & 0xff)) break;
      from = to ^ (n ? (1 << 32 - n) - 1 : -1);
    }
    b[i + 1] = to; b[i + 2] = to >> 8; b[i + 3] = to >> 16; b[i + 4] = to >> 24 & 1 ? 0xff : 0;
    i += 5; last = i - 1 - 4; mask = 0;
  }
}

function* unCall2([main, calls, jumps, bits], size, sink) {
  const p = new Uint16Array(258).fill(1024);
  let code = 0, range = 0xffffffff, r = 0, m = 0, c = 0, j = 0, prev = 0;
  const start = sink.n;
  for (; r < 5; r++) code = (code << 8 | bits[r]) >>> 0;
  sink.room(size);
  const out = sink.b;
  while (sink.n - start < size) {
    if (m >= main.length) throw new Error('cut');
    const x = out[sink.n++] = main[m++];
    if (!(m & 0xfffff)) yield;
    if ((x & 0xfe) !== 0xe8 && !(prev === 0x0f && (x & 0xf0) === 0x80)) { prev = x; continue; }
    const i = x === 0xe8 ? prev : x === 0xe9 ? 256 : 257, bound = (range >>> 11) * p[i];
    prev = x;
    const hit = code >= bound;
    if (hit) { range -= bound; code -= bound; p[i] -= p[i] >> 5; } else { range = bound; p[i] += 2048 - p[i] >> 5; }
    if (range < 0x1000000) { range = range << 8 >>> 0; code = (code << 8 | bits[r++]) >>> 0; }
    if (!hit) continue;
    const from = x === 0xe8 ? calls : jumps, k = x === 0xe8 ? (c += 4) - 4 : (j += 4) - 4;
    const to = (from[k] << 24 | from[k + 1] << 16 | from[k + 2] << 8 | from[k + 3]) - (sink.n - start + 4) | 0;
    for (let s = 0; s < 32 && sink.n - start < size; s += 8) out[sink.n++] = to >> s;
    prev = to >>> 24;
  }
}

// ---- CAB, the box of Windows itself
export async function openCab(b, at, help) {
  const v = view(b), end = at + v.getUint32(at + 8, true), flags = v.getUint16(at + 30, true);
  if (v.getUint32(at + 4, true) || end > b.length + 8 || b[at + 25] !== 1) return null;
  let i = at + 36, extraFolder = 0, extraData = 0;
  if (flags & 4) { extraFolder = b[i + 2]; extraData = b[i + 3]; i += 4 + v.getUint16(i, true); }
  for (let n = (flags & 1 ? 2 : 0) + (flags & 2 ? 2 : 0); n--;) i += zText(b, i, 300).length + 1;
  const folders = [], files = [];
  for (let n = v.getUint16(at + 26, true); n--; i += 8 + extraFolder) {
    let from = at + v.getUint32(i, true), left = v.getUint16(i + 4, true);
    const how = b[i + 6] & 15;
    if (how === 3) { // LZX
      const parts = [], window = b[i + 7];
      let size = 0;
      for (; left-- && from + 8 < b.length; from += 8 + extraData + v.getUint16(from + 4, true)) { parts.push(b.subarray(from + 8 + extraData, from + 8 + extraData + v.getUint16(from + 4, true))); size += v.getUint16(from + 6, true); }
      folders.push(help.over ? null : await help.unpack(sink => lzx(join(...parts), window, size, sink), true));
      continue;
    }
    folders.push(how > 1 ? null : await help.unpack(function* (sink) {
      for (; left--;) {
        const packed = v.getUint16(from + 4, true), data = from + 8 + extraData;
        if (data + packed > b.length) throw new Error('cut');
        if (how) yield* inflate(b, data + 2, sink, 0); else { sink.room(packed); sink.b.set(b.subarray(data, data + packed), sink.n); sink.n += packed; }
        from = data + packed;
      }
      return from;
    }, true));
  }
  i = at + v.getUint32(at + 16, true);
  for (let n = v.getUint16(at + 28, true); n-- && i + 16 < b.length;) {
    const size = v.getUint32(i, true), from = v.getUint32(i + 4, true), name = zText(b, i + 16, 300), box = folders[v.getUint16(i + 8, true)];
    if (box && from + size <= box.bytes.length) files.push({ name, bytes: box.bytes.subarray(from, from + size) });
    else files.push({ name, bytes: new Uint8Array(0), missing: size });
    i += 17 + name.length;
  }
  return files.length ? { by: 'CAB', end, files } : null;
}

// ---- NSIS installers
export async function openNsis(b, at, help) {
  const v = view(b), headSize = v.getUint32(at + 20, true), end = Math.min(b.length, at + v.getUint32(at + 24, true));
  const from = at + 28, first = v.getUint32(from, true), files = [], flagged = i => b[i] < 2 && looksLzma(b, i + 1) ? 1 : 0, looksBzip = i => b[i] === 0x31 && b[i + 1] < 14;
  if (end <= from || headSize < 32) return null;
  let head, body = b.subarray(from, end), start, each = null, lost = 0;
  const lz = looksLzma(b, from) || flagged(from);
  if (lz || looksBzip(from) || b[from + 3] !== 0x80 && first !== headSize) { // everything in one piece
    const skip = lz ? flagged(from) : 0;
    const got = await help.unpack(sink => lz ? lzmaAlone(b, from + skip, end, sink) : looksBzip(from) ? bzip2(b, from, sink, true) : inflate(b, from, sink), true);
    if (!got || got.bytes.length < headSize + 4 || view(got.bytes).getUint32(0, true) !== headSize) return { by: 'NSIS', end, files, locked: false, closed: true };
    if (skip && b[from]) unCall(got.bytes);
    if (got.part) lost = end - got.end;
    body = got.bytes; head = body.subarray(4, 4 + headSize); start = 4 + headSize;
    each = (i, size) => ({ bytes: body.subarray(i, i + size) });
  } else {
    each = async (i, size, packed) => {
      if (!packed) return { bytes: body.subarray(i, i + size) };
      const skip = flagged(from + i), lz = skip || looksLzma(body, i);
      const got = await help.unpack(sink => lz ? lzmaAlone(body, i + skip, i + size, sink) : looksBzip(from + i) ? bzip2(body, i, sink, true) : inflate(body, i, sink));
      if (got && skip && body[i]) unCall(got.bytes);
      return got;
    };
    const size = first & 0x7fffffff;
    head = (await each(4, size, first >>> 31))?.bytes;
    if (!head) return { by: 'NSIS', end, files, closed: true };
    start = 4 + size;
  }
  files.push({ name: 'install script', bytes: head });
  const names = nsisNames(head), w = view(body);
  for (let i = start, n = 1; i + 4 < body.length && !help.over; n++) {
    const word = w.getUint32(i, true), size = word & 0x7fffffff;
    if (i + 4 + size > body.length) break;
    const got = size ? await each(i + 4, size, word >>> 31) : null, name = names.get(i - start) || `file ${n}`;
    if (got) files.push({ name, bytes: got.bytes }); else if (size) files.push({ name, bytes: body.subarray(i + 4, i + 4 + size), locked: true });
    i += 4 + size;
  }
  return { by: 'NSIS', end, files, lost };
}

// The install script says which file goes where: place in the data -> name
function nsisNames(head) {
  const names = new Map(), v = view(head);
  try {
    const block = i => [v.getUint32(4 + i * 8, true), v.getUint32(8 + i * 8, true)], [entries, count] = block(2), [text] = block(3), wide = !head[text] && !head[text + 1];
    for (let i = 0, e = entries; i < Math.min(count, 100000); i++, e += 28) {
      if (v.getUint32(e, true) !== 20) continue;
      const at = text + v.getUint32(e + 8, true) * (wide ? 2 : 1);
      const name = wide ? wide16(head.subarray(at, at + 600)).split('\0')[0] : zText(head, at, 300);
      names.set(v.getUint32(e + 12, true), lastPart(name).replace(/[^\x20-\x7e]/g, ''));
    }
  } catch { /* a strange script: the files are only counted */ }
  return names;
}

// ---- Inno Setup. The files are in one or more pieces, the script is in blocks of 4 KB with a check number in front of each.
export async function openInnoData(b, at, help) {
  const from = at + 4;
  const ways = [];
  if (b[from] <= 40 && b[from + 1]) ways.push(sink => lzma2(b, from + 1, b.length, sink));
  if (looksLzma(b, from)) ways.push(sink => lzmaAlone(b, from, b.length, sink));
  if (b[from] === 0x78) ways.push(sink => inflate(b, from + 2, sink));
  for (const way of ways) {
    const got = await help.unpack(way, true);
    if (got?.bytes.length > 64) return { by: 'Inno Setup', end: Math.max(from, got.end), files: [{ name: '', bytes: got.bytes, mixed: true }] }; // all files in one row
  }
  return null;
}

/** Inno Setup changes the jumps in program code, 64 KB at a time, because it packs better. This puts them back. */
export function innoCalls(b) {
  for (let start = 0; start < b.length; start += 65536) {
    for (let i = start, end = Math.min(start + 65536, b.length) - 4; i < end; i++) {
      if ((b[i] & 0xfe) !== 0xe8) continue;
      if (b[i + 4] === 0 || b[i + 4] === 0xff) {
        const to = (b[i + 1] | b[i + 2] << 8 | b[i + 3] << 16) - (i + 5);
        b[i + 1] = to; b[i + 2] = to >> 8; b[i + 3] = to >> 16;
        if (to & 0x800000) b[i + 4] ^= 0xff;
      }
      i += 4;
    }
  }
  return b;
}

export async function openInnoScript(b, at, help) {
  const v = view(b), files = [];
  let from = at + 64;
  const [, major, minor] = /\((\d+)\.(\d+)/.exec(latin1(b.subarray(at, from))) || [];
  if (major > 6 || major == 6 && minor >= 5) from += 53; // since 6.5 a part about the password comes first
  for (let n = 0; n < 2 && from + 9 < b.length; n++) {
    let size = v.getUint32(from + 4, true), data = from + 9;
    if (b[data - 1] > 1 || from >= at + 117 && !v.getUint32(from + 8, true) && b[from + 12] <= 1) { data += 4; if (b[data - 1] > 1) break; } // newer ones store the size as 8 bytes
    const packed = b[data - 1], parts = [], end = data + size;
    if (end > b.length || size < 16) break;
    for (let i = data; i < end; i += 4100) parts.push(b.subarray(i + 4, Math.min(i + 4100, end)));
    const all = join(...parts), got = packed ? await help.unpack(sink => looksLzma(all, 0) ? lzmaAlone(all, 0, all.length, sink) : inflate(all, 2, sink), true) : { bytes: all };
    if (!got?.bytes.length) break;
    files.push({ name: 'install script', bytes: got.bytes });
    from = end;
  }
  return files.length ? { by: 'Inno Setup', end: from, files } : null;
}

// ---- UPX. Gives the program as it is in memory, and the names of the functions that it wants.
export async function openUpx(b, at, help) {
  const v = view(b), how = b[at + 6], full = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), from = at + 32;
  if (v.getUint32(at, true) !== 0x21585055 || from + packed > b.length || !full || adler(b.subarray(from, from + packed)) !== v.getUint32(at + 12, true)) return null;
  const kind = { 2: 'b', 5: 'd', 8: 'e' }[how], src = b.subarray(from, from + packed);
  const got = await help.unpack(sink => {
    if (kind) return nrv(kind, src, 0, packed, sink, full);
    if (how !== 14) throw new Error('unknown way');
    const box = new Lzma(sink);
    box.props(src[1] & 15, src[1] >> 4, src[0] & 7);
    return box.run(src, 2, packed, full);
  });
  if (!got || got.bytes.length < full) return null;
  const calls = new Map();
  // Near the end UPX keeps the wanted functions: a byte 1 and then the name, one after another
  const mem = got.bytes;
  for (let i = Math.max(0, mem.length - (2 << 20)); i < mem.length; i++) {
    if (mem[i] !== 1 || !/^[A-Za-z_?@]/.test(String.fromCharCode(mem[i + 1]))) continue;
    const name = zText(mem, i + 1, 200);
    if (/^[\w?@$]{3,}$/.test(name) && mem[i + 1 + name.length] === 0) { calls.set(name, -1); i += name.length; }
  }
  return { by: 'UPX', end: from + packed, files: [{ name: '', bytes: mem }], calls };
}

// ---- .NET
/** Programs made as "one single file": a list at the end says where each file is. */
export async function openNetBundle(b, help) {
  const mark = indexOf(b, '\x8b\x12\x02\xb9\x6a\x61\x20\x38\x72\x7b\x93\x02\x14\xd7\xa0\x32\x13\xf5\xb9\xe6\xef\xae\x33\x18\xee\x3b\x2d\xce\x24\xb3\x6a\xae');
  if (mark < 8) return null;
  const v = view(b), u64 = i => v.getUint32(i, true) + v.getUint32(i + 4, true) * 2 ** 32;
  let at = u64(mark - 8);
  const top = at, text = () => { let n = b[at++]; if (n > 127) n = (n & 127) + b[at++] * 128; return latin1(b.subarray(at, at += n)); };
  if (!at || at + 12 > b.length) return null;
  const files = [], major = v.getUint32(at, true), count = v.getUint32(at + 8, true);
  at += 12; text();
  if (major >= 2) at += 40;
  let low = top;
  for (let i = 0; i < Math.min(count, 5000) && at + 24 < b.length; i++) {
    const from = u64(at), size = u64(at + 8), packed = major >= 6 ? u64(at + 16) : 0;
    at += major >= 6 ? 25 : 17;
    const name = text(), has = packed || size;
    if (from + has > b.length) return null;
    low = Math.min(low, from);
    const got = help.over ? null : packed ? await help.unpack(sink => inflate(b, from, sink)) : { bytes: b.subarray(from, from + size) };
    files.push(got ? { name, bytes: got.bytes } : { name, bytes: new Uint8Array(0), missing: size });
  }
  return files.length ? { by: '.NET', at: low, end: at, files } : null;
}

/** Costura and tools like it keep packed .NET libraries among the resources, without any mark of their own. */
export async function openNetResources(b, exe, help) {
  if (!exe.net) return [];
  const { at, size } = exe.net, v = view(b), found = [], names = [...exe.names.keys()].filter(n => /^costura\..*\.compressed$/i.test(n));
  for (let i = at; i + 4 < Math.min(at + size, b.length);) {
    const n = v.getUint32(i, true), from = i + 4;
    if (!n || from + n > b.length) { i += 8; continue; }
    i = from + n + 7 & ~7;
    if (at & 7) i = from + n + (-(from + n - at) & 7);
    if (n < 64 || b[from] === 0x4d && b[from + 1] === 0x5a || v.getUint32(from, true) === 0xbeefcace) continue;
    const got = await help.unpack(sink => inflate(b.subarray(from, from + n), 0, sink));
    if (got && got.bytes.length > 64 && got.end >= n - 8) found.push({ by: '.NET', at: from, end: from + n, files: [{ name: '', bytes: got.bytes }] });
  }
  if (found.length === names.length) found.forEach((f, i) => { f.files[0].name = names[i].replace(/^costura\.|\.compressed$/gi, ''); });
  return found;
}

// ---- pictures, sound, fonts and video. They look like packed data, but they are just that. Gives the place where they end, or 0.
export function mediaEnd(b, at, steps = { left: 2e6 }) {
  if (steps.left < 0) return 0;
  const v = view(b), be = i => i + 4 <= b.length ? v.getUint32(i) : 0, le = i => i + 4 <= b.length ? v.getUint32(i, true) : 0, word = i => latin1(b.subarray(i, i + 4));
  const fits = (n, least = 32) => n >= least && at + n <= b.length ? at + n : 0;
  switch (b[at]) {
    case 0x89: { // PNG
      if (be(at) !== 0x89504e47 || be(at + 4) !== 0x0d0a1a0a) return 0;
      let i = at + 8;
      if (be(i) !== 13) return 0;
      while (i + 12 <= b.length && steps.left-- > 0 && /^[A-Za-z]{4}$/.test(word(i + 4))) { const end = word(i + 4) === 'IEND'; i += 12 + be(i); if (end) return i; }
      return 0;
    }
    case 0xff: { // JPEG
      if (b[at + 1] !== 0xd8 || b[at + 2] !== 0xff || b[at + 3] < 0xc0) return 0;
      let i = at + 2;
      while (i + 4 < b.length && b[i] === 0xff && b[i + 1] !== 0xda) i += 2 + b[i + 2] * 256 + b[i + 3];
      if (b[i] !== 0xff || b[i + 1] !== 0xda) return 0;
      for (const from = i += 2; i + 1 < b.length || (steps.left -= (i - from) / 16, false); i++) if (b[i] === 0xff && b[i + 1] && (b[i + 1] < 0xd0 || b[i + 1] > 0xd7) && b[i + 1] !== 0xff) { if (b[i + 1] === 0xd9) return i + 2; if (b[i + 1] < 0xc0) return 0; i += 1 + b[i + 2] * 256 + b[i + 3]; }
      return 0;
    }
    case 0x4f: { // OGG
      let i = at;
      while (steps.left-- > 0 && word(i) === 'OggS' && !b[i + 4]) { let n = 27 + b[i + 26]; for (let k = 0; k < b[i + 26]; k++) n += b[i + 27 + k]; i += n; }
      return i > at && i <= b.length ? i : 0;
    }
    case 0x52: { // Plain sound is never as mixed as packed data, so that kind is not believed
      if (word(at) !== 'RIFF' || !/^(WAVE|WEBP|AVI |ACON)$/.test(word(at + 8)) || steps.left-- < 0) return 0;
      const end = fits(le(at + 4) + 8);
      if (word(at + 8) === 'WAVE' && end) { if (word(at + 12) !== 'fmt ' || b[at + 20] === 1 && end - at > 16384 && disorder(b, at + (end - at >> 1), 4096) > 7.85) return 0; }
      return end;
    }
    case 0x77: return /^wOF[F2]$/.test(word(at)) ? fits(be(at + 8), 64) : 0;
    case 0x49: { // MP3 with a label in front
      if (latin1(b.subarray(at, at + 3)) !== 'ID3' || b[at + 3] > 4) return 0;
      steps.left -= 100;
      return mp3End(b, at + 10 + (b[at + 6] << 21 | b[at + 7] << 14 | b[at + 8] << 7 | b[at + 9]));
    }
    case 0x66: { // MP4: the word comes after the size
      if (word(at) !== 'ftyp' || at < 4 || be(at - 4) > 256) return 0;
      let i = at - 4, n = 0;
      while (steps.left-- > 0 && /^[a-z0-9]{4}$/i.test(word(i + 4)) && be(i) >= 8) { i += be(i); n++; }
      return n > 1 && i <= b.length ? i : 0;
    }
  }
  return 0;
}

function mp3End(b, at) {
  let n = 0;
  for (; at + 4 < b.length && b[at] === 0xff && (b[at + 1] & 0xfe) === 0xfa; n++) {
    const old = !(b[at + 1] & 8), rate = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0][b[at + 2] >> 4], speed = [44100, 48000, 32000, 0][b[at + 2] >> 2 & 3];
    if (old || !rate || !speed) break;
    at += Math.floor(144000 * rate / speed) + (b[at + 2] >> 1 & 1);
  }
  return n > 3 ? Math.min(at, b.length) : 0;
}

// ---- MSI installers. The file is like a small disk of its own: a table says which piece comes after which.
export async function openMsi(b, at, help) {
  const v = view(b), size = 1 << v.getUint16(at + 30, true), small = 1 << v.getUint16(at + 32, true), cut = v.getUint32(at + 56, true);
  if (size !== 512 && size !== 4096 || small !== 64) return null;
  const place = n => at + (n + 1) * size, per = size / 4, most = Math.ceil((b.length - at) / size), tables = [];
  for (let i = 0; i < 109; i++) { const n = v.getUint32(at + 76 + i * 4, true); if (n < most) tables.push(n); }
  for (let n = v.getUint32(at + 68, true), k = 0; n < most && place(n) + size <= b.length && k < 10000; k++) {
    for (let i = 0; i < per - 1; i++) { const t = v.getUint32(place(n) + i * 4, true); if (t < most) tables.push(t); }
    n = v.getUint32(place(n) + size - 4, true);
  }
  const after = n => { const t = tables[Math.floor(n / per)]; return t === undefined || place(t) + size > b.length ? -1 : v.getUint32(place(t) + n % per * 4, true); };
  const chain = (n, want) => { // the pieces of one file, as few and as long as possible
    const parts = [];
    let got = 0, end = at;
    for (let k = 0; n < most && n >= 0 && k <= most && got < want; k++, n = after(n)) {
      const from = place(n), last = parts.at(-1);
      if (from + size > b.length + size) break;
      if (last && last[1] === from) last[1] += size; else parts.push([from, from + size]);
      got += size; end = Math.max(end, from + size);
    }
    return { bytes: parts.length === 1 ? b.subarray(parts[0][0], Math.min(parts[0][0] + want, parts[0][1])) : join(...parts.map(([f, t]) => b.subarray(f, t))).subarray(0, want), end };
  };
  const list = chain(v.getUint32(at + 48, true), 64 << 20).bytes, w = view(list), files = [];
  let end = at + size, used = 0;
  for (let i = 0; i + 128 <= list.length && files.length < 5000 && !help.over; i += 128) {
    const kind = list[i + 66], first = w.getUint32(i + 116, true), n = w.getUint32(i + 120, true);
    if (kind === 5 || kind !== 2 || n < cut || !n || n > b.length || (used += n) > b.length * 2) continue; // the smallest ones are not needed
    const { bytes, end: to } = chain(first, n);
    end = Math.max(end, to);
    files.push({ name: '', bytes });
  }
  return files.length ? { by: 'MSI', end, files } : null;
}
