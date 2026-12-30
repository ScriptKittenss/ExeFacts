// Names of the tools that lock programs. The programs here are made up: only their shape and a few bytes are like the real ones.
import assert from 'node:assert/strict';
import { randomFillSync } from 'node:crypto';
import test from 'node:test';
import { scan } from '../src/scan.js';
import { loadRules } from '../tools/rules.mjs';

const rules = loadRules();
const CODE = 0x60000020, OPEN = 0xe0000060, DATA = 0xc0000040, noise = randomFillSync(Buffer.alloc(0x8000));
const plain = Buffer.alloc(0x8000, 'mov eax, ebx; push; call a normal function; ret; ');
const start = (hex, rest = noise) => Buffer.concat([Buffer.from(hex.replaceAll('.', '7'), 'hex'), rest]).subarray(0, rest.length);
const VMP = '50f01ffdfd8947926cbfb4d6c257f07e4cf4cec9c2cf2d2460819cbf099912a717ac3635ca8a37b0755fbcad7d7ba9e571684e427e245bd4535dcb04b9e0d72b156890267784881f8d93d1216e25037efe0446f6e7a3ec941ed6a624653f0ccdce84ccb8cbb227a0c8ebdc19d749';

// parts: [flags, bytes, or a number for a part that is empty in the file]. first: the part where the program starts
function make(parts, first, stub = '') {
  const b = Buffer.alloc(0x400 + parts.reduce((n, [, x]) => n + (x.length || 0), 0)), pe = 0x80;
  b.write('MZ'); b.write(stub, 0x2e, 'latin1'); b.writeUInt32LE(pe, 0x3c); b.write('PE\0\0', pe); b.writeUInt16LE(0x8664, pe + 4); b.writeUInt16LE(parts.length, pe + 6); b.writeUInt16LE(0xf0, pe + 20);
  b.writeUInt16LE(0x20b, pe + 24); b.writeUInt32LE(16, pe + 24 + 108);
  let at = 0x400, rva = 0x1000;
  parts.forEach(([flags, x], i) => {
    const o = pe + 24 + 0xf0 + 40 * i, size = x.length || 0, room = size || x;
    b.write('.q' + i * 7, o); b.writeUInt32LE(room, o + 8); b.writeUInt32LE(rva, o + 12); b.writeUInt32LE(size, o + 16); b.writeUInt32LE(size && at, o + 20); b.writeUInt32LE(flags, o + 36);
    if (i === first) b.writeUInt32LE(rva, pe + 24 + 16);
    if (size) { x.copy(b, at); at += size; }
    rva += Math.ceil(room / 4096) * 4096;
  });
  return new Uint8Array(b);
}
const blind = async (...what) => (await scan(make(...what), 'a.exe', rules)).blind;

test('VMProtect is named by the mark in its code, whatever the parts are called', async () => {
  const marked = Buffer.concat([plain, Buffer.from(VMP, 'hex'), plain]);
  assert.deepEqual(await blind([[CODE, plain], [CODE, marked]], 0), { why: 'packed', by: 'VMProtect' });
  assert.equal(await blind([[CODE, plain], [DATA, marked]], 0), null); // only words in a list, not code
  marked[plain.length + 60] ^= 0x10;
  assert.equal(await blind([[CODE, plain], [CODE, marked]], 0), null); // one wrong bit is enough to say nothing
});

test('without the mark it says "probably", and only for the exact shape', async () => {
  const shape = [[CODE, 0x1000], [DATA, 0x1000], [CODE, 0x90000], [DATA, plain.subarray(0, 0xa00)], [CODE, start('68112233a0e855667700')]];
  assert.deepEqual(await blind(shape, 4), { why: 'likely', by: 'VMProtect' });
  const all = [[CODE, 0x1000], [DATA, 0x1000], [DATA, 0x1000], [DATA, 0x1000], [CODE, 0x90000], [DATA, plain.subarray(0, 0xa00)], [CODE, plain]]; // all of the usual parts are empty: then the start does not matter
  assert.deepEqual(await blind(all, 6), { why: 'likely', by: 'VMProtect' });
  const other = [...shape]; other[0] = [CODE, plain];
  assert.notEqual((await blind(other, 4))?.by, 'VMProtect');
});

test('Themida, Enigma, ASPack, PECompact and MPRESS are named by how they start', async () => {
  const themida = [CODE, start('e88201000041524989e24152498b7210498b7a20fcb2808a')];
  assert.deepEqual(await blind([[CODE, plain], [OPEN, 0x400000], themida], 2), { why: 'packed', by: 'Themida' });
  assert.notEqual((await blind([[CODE, plain], themida], 1))?.by, 'Themida');
  for (const [by, hex] of [['Enigma', '60e8000000005d81ed........81ed........e9'], ['ASPack', '60e803000000e9eb045d4555c3e801000000eb5dbb'], ['PECompact', 'b8........5064ff35000000006489250000000033c08908504543']])
    assert.deepEqual(await blind([[OPEN, start(hex)]], 0), { why: 'packed', by });
  assert.deepEqual(await blind([[OPEN, noise]], 0, 'Win64 .EXE.\r\n'), { why: 'packed', by: 'MPRESS' });
});

test('a program that unpacks itself is never called fine, also when nobody knows the tool', async () => {
  assert.deepEqual(await blind([[CODE, plain], [OPEN, noise.subarray(0, 0x2000)]], 1), { why: 'wrapped', by: '' });
  assert.deepEqual(await blind([[OPEN, 0x9000], [OPEN, plain]], 1), { why: 'wrapped', by: '' });
  assert.equal(await blind([[CODE, plain], [DATA, plain]], 0), null);
  assert.equal(await blind([[OPEN, plain]], 0), null); // odd, but nothing is packed
});
