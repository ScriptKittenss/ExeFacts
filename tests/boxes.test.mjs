// Packed files. boxes.json holds one tiny pretend program, packed with the real tools: UPX, 7-Zip, NSIS and so on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { makeExe } from '../src/example.js';
import { Help } from '../src/open.js';
import { openSeven, openXz } from '../src/boxes.js';
import { scan } from '../src/scan.js';

const boxes = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('boxes.json', import.meta.url)))).map(([k, v]) => [k, Buffer.from(v, 'base64')]));
const rules = [
  { id: 'words', level: 'stop', find: [{ text: ['these pretend words'] }, { text: ['second pretend line'] }, { calls: ['CreateRemoteThread'] }] },
  { id: 'script', level: 'careful', find: [{ text: ['the pretend script line'] }] },
];
const look = (bytes, limits) => scan(new Uint8Array(bytes), 'a.exe', rules, undefined, limits);
const glue = (...parts) => look(makeExe({ glue: Buffer.concat(parts) }));
const noise = n => { const b = Buffer.alloc(n); let x = 7; for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x; } return b; };
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };

for (const [kind, by] of [['upxNrv', 'UPX'], ['upxLzma', 'UPX']]) test(`a program packed with ${kind} is opened`, async () => {
  const r = await look(boxes[kind]);
  assert.equal(r.answer, 'stop');
  assert.equal(r.blind, null);
  assert.equal(r.exe.opened[0].by, by);
});

test('a UPX program with a wiped mark can not be read, and it says so', async () => {
  const b = Buffer.from(boxes.upxNrv);
  b.write('XXXX', b.indexOf('UPX!'));
  assert.equal((await look(b)).blind.why, 'packed');
});

for (const [kind, by] of Object.entries({ seven: '7-Zip', sevenBcj2: '7-Zip', zip: 'ZIP', nsisSolid: 'NSIS', nsisZlib: 'NSIS', xz: 'XZ', zstd: 'Zstandard', lzma: 'LZMA', inno: 'Inno Setup' })) {
  test(`${kind} at the end of a program is opened`, async () => {
    const r = await glue(boxes[kind]);
    assert.equal(r.answer, 'stop', kind);
    assert.ok(r.exe.opened.some(o => o.by === by && o.files));
    const { inside } = r.found[0].seen[0];
    if (/seven|zip|nsis/.test(kind)) assert.match(inside, /app\.exe$/);
    if (/^(seven|zip|nsis\w+)$/.test(kind)) assert.ok(r.found[1].seen.some(s => s.inside === 'run.bat'));
  });
}

test('packed programs come out exactly as they were', async () => {
  for (const [open, kind] of [[openSeven, 'seven'], [openSeven, 'sevenBcj2'], [openXz, 'xz']]) {
    const { files } = await open(new Uint8Array(boxes[kind]), 0, new Help());
    assert.deepEqual(Buffer.from(files.find(f => f.name !== 'run.bat').bytes), boxes.program);
  }
});

test('zlib, gzip and a box in a box in a box are opened', async () => {
  for (const pack of [deflateSync, gzipSync, x => gzipSync(deflateSync(gzipSync(x)))]) assert.equal((await glue(pack(boxes.program))).answer, 'stop');
});

test('a program that is stored inside as it is gets its own check', async () => {
  const r = await glue(boxes.program);
  assert.equal(r.exe.programs.length, 1);
  assert.equal(r.answer, 'stop');
});

test('signs from two different programs in one box do not add up', async () => {
  const half = [makeExe({ text: ['these pretend words'] }), makeExe({ text: ['second pretend line'], calls: { 'KERNEL32.dll': ['CreateRemoteThread'] } })];
  const r = await glue(...half.map(h => gzipSync(h)));
  assert.equal(r.exe.programs.length, 2);
  assert.notEqual(r.answer, 'stop');
});

test('locked data is called unread, and a little of it does not hide the rest', async () => {
  assert.equal((await glue(boxes.sevenLocked, Buffer.alloc(8192))).answer, 'blind');
  const text = Buffer.from('normal words in a normal program '.repeat(40000));
  assert.equal((await glue(noise(600000))).answer, 'blind');
  assert.equal((await glue(text, noise(1000000))).answer, 'partly');
  assert.equal((await glue(text, noise(100000))).answer, 'none');
});

test('locked data can not hide behind a few bytes that look like sound or a signature', async () => {
  const wav = Buffer.concat([Buffer.from('RIFF'), u32(900000), Buffer.from('WAVE')]);
  assert.equal((await glue(wav, noise(900000))).answer, 'blind');
  const exe = makeExe({ glue: noise(900000) }), v = new DataView(exe.buffer);
  v.setUint32(0x98 + 112 + 32, exe.length - 900000, true);
  v.setUint32(0x98 + 112 + 36, 900000, true);
  assert.equal((await look(exe)).answer, 'blind');
});

test('broken boxes do not lose the signs in the rest of the file, and do not stop the page', async () => {
  const words = Buffer.from('\0these pretend words\0second pretend line\0CreateRemoteThread\0');
  const starts = ['7z\xbc\xaf\x27\x1c', 'MSCF', 'PK\x03\x04', '\x1f\x8b\x08\x00', '\xfd7zXZ\0', '\x28\xb5\x2f\xfd', '\0\0\0\0\xef\xbe\xad\xdeNullsoftInst', 'zlb\x1a', 'MZ', 'OggS\0', 'Inno Setup Setup Data (6.2.0)', '\x5d\0\0\x80\0'];
  for (const s of starts) for (const fill of [0, 1, 0x7f, 0xff]) {
    const r = await glue(words, Buffer.from(s, 'latin1'), Buffer.alloc(3000, fill), words);
    assert.equal(r.answer, 'stop', s);
  }
});

test('files made to keep it busy forever do not', async () => {
  const started = Date.now();
  const xz = Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0, 0, 1, 0, 0, 0, 0, 2, 1, 0x21, 0xff, 0xff, 0xff, 0x7f, 0, 0, 0, 0, 0, 0, 0]);
  const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from([0, 0, 0, 0]), Buffer.from('aaaa\0\0\0\0')]);
  const tiny = Buffer.concat([Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0x21, 1, 28, 0, 0, 0, 0, 0, 0, 0]), Buffer.concat(Array(8000).fill(Buffer.from([0xe0, 0, 0, 0, 6, 44, 0, 0, 0, 0, 0, 0, 0])))]);
  for (const bad of [xz, Buffer.concat(Array(40000).fill(png)), tiny]) await glue(bad);
  assert.ok(Date.now() - started < 20000, `${Date.now() - started} ms`);
});

test('a small file that unpacks to something huge stops at the limit, and says that there was more', async () => {
  const bomb = gzipSync(Buffer.alloc(40 << 20)), r = await look(makeExe({ glue: Buffer.concat(Array(20).fill(bomb)) }), { out: 32 << 20 });
  assert.equal(r.exe.full, true);
  assert.equal(r.answer, 'partly');
});

test('files that share the same bytes many times stop at the limit too', async () => {
  const data = deflateRawSync(Buffer.alloc(32768, 97)), piece = Buffer.concat([u32(0), Buffer.from([data.length + 2 & 255, data.length + 2 >> 8, 0, 128]), Buffer.from('CK'), data]);
  const file = Buffer.concat([u32(32768 * 100, 0), Buffer.alloc(8), Buffer.from('a.txt\0')]), files = Buffer.concat(Array(3000).fill(file)), at = 44 + files.length;
  const head = Buffer.alloc(36);
  head.write('MSCF'); head.writeUInt32LE(at + piece.length * 100, 8); head.writeUInt32LE(44, 16); head[24] = 3; head[25] = 1; head.writeUInt16LE(1, 26); head.writeUInt16LE(3000, 28);
  const r = await look(makeExe({ glue: Buffer.concat([head, u32(at), Buffer.from([100, 0, 1, 0]), files, Buffer.concat(Array(100).fill(piece))]) }), { out: 32 << 20 });
  assert.equal(r.exe.full, true);
});

test('an app made with Tauri: files packed with Brotli are found through the list of names', async () => {
  const page = brotliCompressSync(Buffer.from('<p>these pretend words</p> <p>second pretend line</p>'.repeat(20))), name = '/index.html';
  const exe = makeExe({ text: ['CreateRemoteThread '] }), v = new DataView(exe.buffer), base = 0x140000000, rva = p => p - 0x400 + 0x1000;
  const size = exe.length - 0x400, big = new Uint8Array(0x400 + size + 4096);
  big.set(exe);
  const w = new DataView(big.buffer), at = 0x400 + size, put = (i, n) => { w.setUint32(i, n >>> 0, true); w.setUint32(i + 4, Math.floor(n / 2 ** 32), true); };
  put(0x98 + 24, base); w.setUint32(0x98 + 240 + 8, size + 4096, true); w.setUint32(0x98 + 240 + 16, size + 4096, true); w.setUint32(0x98 + 240 + 36, 0x40000040, true);
  put(at, base + rva(at + 64)); put(at + 8, name.length); put(at + 16, base + rva(at + 128)); put(at + 24, page.length);
  big.set(Buffer.from(name), at + 64); big.set(page, at + 128);
  const r = await look(big);
  assert.equal(v.getUint16(0x98, true), 0x20b);
  assert.deepEqual(r.exe.opened, [{ by: 'Brotli', files: 1, locked: 0 }]);
  assert.equal(r.found[0].seen[0].inside, 'index.html');
});
