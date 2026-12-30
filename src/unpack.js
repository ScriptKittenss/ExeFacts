// The unpackers: Deflate, LZMA, LZMA2 and the ones of UPX. Each one only turns bytes into bytes. Nothing is ever run.
// They are generators that stop now and then and say how far they are, so that the page stays alive and can give up on a file that never ends.

const PAUSE = 1 << 20; // unpacked bytes between two stops

export class Full extends Error {} // the output reached its limit

/** Collects unpacked bytes, up to a limit. */
export class Sink {
  constructor(cap) { this.cap = cap; this.n = 0; this.b = new Uint8Array(0); }
  /** Makes room at once for a size that is known, so that nothing has to be moved later. */
  expect(k) { if (k > 0 && !this.n && k <= this.cap) this.b = new Uint8Array(k); }
  room(k) {
    const want = this.n + k;
    if (want > this.cap) throw new Full('too big');
    if (want <= this.b.length) return;
    const b = new Uint8Array(Math.min(this.cap, Math.max(want, this.b.length * 2, 4096)));
    b.set(this.b.subarray(0, this.n));
    this.b = b;
  }
  copy(back, k, oldest = 0) {
    if (back < 1 || this.n - back < oldest) throw new Error('points before the start');
    this.room(k);
    const b = this.b;
    let n = this.n;
    if (back >= k) b.copyWithin(n, n - back, n - back + k), n += k;
    else while (k--) { b[n] = b[n - back]; n++; }
    this.n = n;
  }
  get done() { return this.b.subarray(0, this.n); }
}

// ---- Deflate, as in ZIP, GZIP, PNG and .NET
const LEN = [], DIST = [];
for (let i = 0, base = 3; i < 28; i++) { const more = i < 8 ? 0 : (i >> 2) - 1; LEN.push([base, more]); base += 1 << more; }
LEN.push([258, 0]);
for (let i = 0, base = 1; i < 30; i++) { const more = i < 4 ? 0 : (i >> 1) - 1; DIST.push([base, more]); base += 1 << more; }

// Turns code lengths into a table: the next bits of the input -> symbol * 16 + how many bits it takes
function huffman(lengths) {
  const count = new Uint16Array(16), next = new Uint16Array(17);
  for (const l of lengths) count[l]++;
  count[0] = 0;
  let max = 15, code = 0;
  while (max && !count[max]) max--;
  for (let l = 1; l <= 15; l++) { code = (code + count[l - 1]) << 1; next[l] = code; if (code + count[l] > 1 << l) throw new Error('bad code'); }
  const table = new Uint16Array(1 << max);
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s];
    if (!l) continue;
    let bits = 0;
    for (let c = next[l]++, i = 0; i < l; i++, c >>= 1) bits = bits << 1 | c & 1;
    for (; bits < table.length; bits += 1 << l) table[bits] = s << 4 | l;
  }
  return { table, mask: table.length - 1 };
}
let fixed;

/** Unpacks from place at into the sink. Gives the place where it ended. */
export function* inflate(src, at, sink, oldest = sink.n) {
  let bits = 0, have = 0, stop = sink.n + PAUSE;
  const need = n => { while (have < n) { if (at > src.length + 4) throw new Error('cut'); bits |= (src[at++] || 0) << have; have += 8; } };
  const take = n => { if (!n) return 0; need(n); const v = bits & (1 << n) - 1; bits >>>= n; have -= n; return v; };
  const symbol = ({ table, mask }) => { need(15); const e = table[bits & mask], l = e & 15; if (!l) throw new Error('bad code'); bits >>>= l; have -= l; return e >> 4; };
  for (let last = 0; !last;) {
    last = take(1);
    const kind = take(2);
    if (kind === 0) {
      take(have & 7);
      const size = take(16);
      if ((size ^ take(16)) !== 0xffff) throw new Error('bad block');
      at -= have >> 3; bits = have = 0;
      if (at + size > src.length) throw new Error('cut');
      sink.room(size);
      sink.b.set(src.subarray(at, at + size), sink.n);
      sink.n += size; at += size;
      if (sink.n > stop) { stop = sink.n + PAUSE; yield at; }
      continue;
    }
    if (kind === 3) throw new Error('bad block');
    let words, places;
    if (kind === 1) [words, places] = fixed ||= [huffman(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), huffman(Array(30).fill(5))];
    else {
      const a = take(5) + 257, b = take(5) + 1, c = take(4) + 4, small = new Uint8Array(19), all = new Uint8Array(a + b);
      if (a > 286) throw new Error('bad code');
      for (let i = 0; i < c; i++) small[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = take(3);
      const first = huffman(small);
      for (let i = 0; i < a + b;) {
        const s = symbol(first);
        if (s < 16) { all[i++] = s; continue; }
        const l = s === 16 ? all[i - 1] : 0;
        let n = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7);
        if (l === undefined || i + n > a + b) throw new Error('bad code');
        while (n--) all[i++] = l;
      }
      words = huffman(all.subarray(0, a)); places = huffman(all.subarray(a));
    }
    for (;;) {
      const s = symbol(words);
      if (s < 256) { if (sink.n === sink.b.length) sink.room(1); sink.b[sink.n++] = s; continue; }
      if (s === 256) break;
      if (s > 285) throw new Error('bad code');
      const [base, more] = LEN[s - 257], k = base + take(more), d = symbol(places);
      if (d > 29) throw new Error('bad code');
      const [far, extra] = DIST[d];
      sink.copy(far + take(extra), k, oldest);
      if (sink.n > stop) { stop = sink.n + PAUSE; yield at; }
    }
  }
  at -= have >> 3;
  if (at > src.length) throw new Error('cut');
  return at;
}

// ---- LZMA, as in 7-Zip, most installers and UPX
export class Lzma {
  constructor(sink) { this.sink = sink; this.oldest = sink.n; }
  props(lc, lp, pb) {
    if (lc + lp > 4 || pb > 4) throw new Error('bad settings');
    Object.assign(this, { lc, lp, pb });
    this.reset();
  }
  /** The settings as one byte, the way most files store them. */
  propsByte(b) { if (b >= 225) throw new Error('bad settings'); this.props(b % 9, Math.floor(b / 9) % 5, Math.floor(b / 45)); }
  reset() {
    this.p = new Uint16Array(1984 + (0x300 << this.lc + this.lp)).fill(1024);
    this.state = 0;
    this.reps = [0, 0, 0, 0];
  }
  /** Unpacks src from at to end. size is how much must come out, or -1 if the data says when it ends. */
  * run(src, at, end, size = -1) {
    const { sink, p, lc, lp, pb, oldest } = this, start = sink.n;
    // Where each part of the big table starts
    const MATCH = 0, REP = 192, G0 = 204, G1 = 216, G2 = 228, LONG = 240, SLOT = 432, SPECIAL = 688, ALIGN = 803, LENGTH = 819, REPLEN = 1333, LITERAL = 1984;
    let [r0, r1, r2, r3] = this.reps, state = this.state, range = 0xffffffff, code = 0, stop = sink.n + PAUSE;
    for (let i = 0; i < 5; i++) code = (code << 8 | src[at++]) >>> 0;
    const low = () => { // the range got small: read one more byte
      if (at >= end) { if (at++ > end + 8) throw new Error('cut'); }
      range = range << 8 >>> 0; code = (code << 8 | (at < end ? src[at++] : 0)) >>> 0;
    };
    const bit = i => {
      const v = p[i], bound = (range >>> 11) * v;
      let out;
      if (code < bound) { range = bound; p[i] = v + (2048 - v >> 5); out = 0; } else { range -= bound; code -= bound; p[i] = v - (v >> 5); out = 1; }
      if (range < 0x1000000) low();
      return out;
    };
    const tree = (from, n) => { let m = 1; for (let i = n; i--;) m = m << 1 | bit(from + m); return m - (1 << n); };
    const back = (from, n) => { let m = 1, out = 0; for (let i = 0; i < n; i++) { const b = bit(from + m); m = m << 1 | b; out |= b << i; } return out; };
    const length = (from, pos) => !bit(from) ? tree(from + 2 + (pos << 3), 3) : !bit(from + 1) ? 8 + tree(from + 130 + (pos << 3), 3) : 16 + tree(from + 258, 8);
    const posMask = (1 << pb) - 1, litMask = (1 << lp) - 1;
    let ended = false;
    while (size < 0 || sink.n - start < size) {
      if (sink.n > stop) { stop = sink.n + PAUSE; yield at; }
      if (size < 0 && at > end) break;
      const n = sink.n - oldest, pos = n & posMask;
      if (!bit(MATCH + (state << 4) + pos)) {
        const prev = n ? sink.b[sink.n - 1] : 0, from = LITERAL + 0x300 * (((n & litMask) << lc) + (prev >> 8 - lc));
        let m = 1;
        if (state >= 7) {
          if (r0 >= n) throw new Error('points before the start');
          let old = sink.b[sink.n - r0 - 1];
          while (m < 0x100) {
            const o = old >> 7 & 1, b = bit(from + (1 + o << 8) + m);
            old <<= 1; m = m << 1 | b;
            if (o !== b) break;
          }
        }
        while (m < 0x100) m = m << 1 | bit(from + m);
        if (sink.n === sink.b.length) sink.room(1);
        sink.b[sink.n++] = m;
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      let k;
      if (bit(REP + state)) {
        if (!bit(G0 + state)) {
          if (!bit(LONG + (state << 4) + pos)) { state = state < 7 ? 9 : 11; sink.copy(r0 + 1, 1, oldest); continue; }
        } else {
          let d;
          if (!bit(G1 + state)) d = r1; else { if (!bit(G2 + state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; }
          r1 = r0; r0 = d;
        }
        k = length(REPLEN, pos);
        state = state < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0;
        k = length(LENGTH, pos);
        state = state < 7 ? 7 : 10;
        const slot = tree(SLOT + (Math.min(k, 3) << 6), 6);
        r0 = slot;
        if (slot > 3) {
          const more = (slot >> 1) - 1;
          r0 = (2 | slot & 1) << more;
          if (slot < 14) r0 += back(SPECIAL + r0 - slot - 1 + 0, more);
          else {
            let far = 0;
            for (let i = more - 4; i--;) { range >>>= 1; if (code >= range) { code -= range; far = far << 1 | 1; } else far <<= 1; if (range < 0x1000000) low(); }
            r0 = (r0 + far * 16 + back(ALIGN, 4)) >>> 0;
            if (r0 === 0xffffffff) { ended = true; break; }
          }
        }
      }
      k += 2;
      if (size >= 0) k = Math.min(k, size - (sink.n - start));
      sink.copy(r0 + 1, k, oldest);
    }
    this.reps = [r0, r1, r2, r3]; this.state = state;
    if (size >= 0 && !ended && at > end) throw new Error('cut');
    return at;
  }
}

/** LZMA2: LZMA in pieces. Gives the place where it ended. */
export function* lzma2(src, at, end, sink) {
  const box = new Lzma(sink);
  let ready = false;
  while (at < end) {
    const c = src[at++];
    if (c === 0) return at;
    const u16 = i => src[i] << 8 | src[i + 1];
    if (c < 3) {
      if (c === 1) box.oldest = sink.n;
      const size = u16(at) + 1;
      at += 2;
      if (at + size > end) throw new Error('cut');
      sink.room(size); sink.b.set(src.subarray(at, at + size), sink.n); sink.n += size; at += size;
      continue;
    }
    if (c < 0x80) throw new Error('bad piece');
    const size = ((c & 31) << 16 | u16(at)) + 1, packed = u16(at + 2) + 1, how = c >> 5 & 3;
    at += 4;
    if (how === 3) box.oldest = sink.n;
    if (how >= 2) { box.propsByte(src[at++]); ready = true; } else if (how === 1) box.reset();
    if (!ready || at + packed > end) throw new Error('bad piece');
    yield* box.run(src, at, at + packed, size);
    at += packed;
    yield at;
  }
  throw new Error('cut');
}

// ---- NRV2B, NRV2D and NRV2E, the small ones of UPX
export function* nrv(kind, src, at, end, sink, size) {
  let word = 0, left = 0, last = 1, stop = sink.n + PAUSE;
  const start = sink.n;
  const bit = () => {
    if (!left) { if (at + 4 > end) throw new Error('cut'); word = src[at] | src[at + 1] << 8 | src[at + 2] << 16 | src[at + 3] << 24; at += 4; left = 32; }
    left--;
    const b = word >>> 31; word <<= 1;
    return b;
  };
  const grow = m => { if (m > 0x3fffffff) throw new Error('bad number'); return m * 2 + bit(); };
  for (;;) {
    while (bit()) { if (at >= end) throw new Error('cut'); sink.room(1); sink.b[sink.n++] = src[at++]; }
    if (sink.n > stop) { stop = sink.n + PAUSE; yield at; }
    let far = 1, k = 0;
    for (;;) { far = grow(far); if (bit()) break; if (kind !== 'b') far = grow(far - 1); }
    if (far === 2) { far = last; if (kind !== 'b') k = bit(); } else {
      far = (far - 3) * 256 + src[at++];
      if (far >>> 0 === 0xffffffff || far > 0xfffffffe) break;
      if (kind !== 'b') { k = ~far & 1; far = Math.floor(far / 2); }
      last = ++far;
    }
    if (kind === 'e') {
      if (k) k = 1 + bit();
      else if (bit()) k = 3 + bit();
      else { k = 1; do k = grow(k); while (!bit()); k += 3; }
    } else {
      if (kind === 'b') k = bit();
      k = k * 2 + bit();
      if (!k) { k = 1; do k = grow(k); while (!bit()); k += 2; }
    }
    if (far > (kind === 'b' ? 0xd00 : 0x500)) k++;
    sink.copy(far, k + 1, start);
    if (sink.n - start > size) throw new Error('too long');
  }
  return at;
}
