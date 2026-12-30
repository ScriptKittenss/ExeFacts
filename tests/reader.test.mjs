import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { makeExample, makeExe } from '../src/example.js';
import { scan } from '../src/scan.js';
import { loadRules } from '../tools/rules.mjs';

const rules = loadRules();
const look = (what, name = 'a.exe') => scan(makeExe(what), name, rules);
const ids = r => r.found.map(f => f.rule.id);
const wide = s => [...s].join('\0') + '\0';

test('an empty program gets no warning, and is never called safe', async () => {
  const r = await look({ calls: { 'KERNEL32.dll': ['ExitProcess'] } });
  assert.equal(r.answer, 'none');
  assert.deepEqual(r.found, []);
});

test('the example shows a stop', async () => {
  const r = await scan(makeExample(), 'a.exe', rules);
  assert.equal(r.answer, 'stop');
  assert.ok(ids(r).includes('browser-passwords') && ids(r).includes('discord-login') && ids(r).includes('internet'));
});

test('words stored with two bytes per letter are found too', async () => {
  const r = await look({ text: ['Add-MpPreference', '-ExclusionPath'].map(wide) });
  assert.deepEqual(ids(r), ['antivirus-off']);
});

test('it says exactly where in the file a clue is', async () => {
  for (const word of ['Add-MpPreference -ExclusionPath', wide('Add-MpPreference -ExclusionPath')]) {
    const bytes = makeExe({ glue: Buffer.concat([Buffer.alloc((9 << 20) + 3, '\x01ab\0'), Buffer.from('\0\0' + word + '\0')]) });
    const [{ seen }] = (await scan(bytes, 'a.exe', rules)).found;
    assert.equal(seen[0].at, Buffer.from(bytes).indexOf(word));
  }
  const bytes = makeExe({ calls: { 'WS2_32.dll': ['send'], 'CRYPT32.dll': ['CryptUnprotectData'] }, text: ['\\Google\\Chrome\\User Data', 'Login Data'] });
  const seen = (await scan(bytes, 'a.exe', rules)).found.flatMap(f => f.seen);
  assert.equal(seen.find(s => s.text === 'CryptUnprotectData').at, Buffer.from(bytes).indexOf('CryptUnprotectData'));
  assert.equal(seen.find(s => /ws2_32/i.test(s.text)).at, Buffer.from(bytes).indexOf('WS2_32.dll'));
});

test('clues on the edge between two pieces of a big file are found', async () => {
  const glue = new Uint8Array(17 << 20).fill(65);
  const word = Buffer.from('\0Add-MpPreference -ExclusionPath\0');
  for (const at of [(8 << 20) - 0x600 - 10, (16 << 20) - 0x600 - 20]) {
    const g = glue.slice();
    g.set(word, at);
    assert.deepEqual(ids(await look({ glue: g })), ['antivirus-off']);
  }
});

test('packed files say "I cannot see inside"', async () => {
  assert.deepEqual((await look({ sections: ['UPX0', 'UPX1'] })).blind, { why: 'packed', by: 'UPX' });
  assert.deepEqual((await look({ sections: ['.text', '.vmp0'] })).blind, { why: 'packed', by: 'VMProtect' });
  const noise = new Uint8Array(1 << 20);
  for (let i = 0; i < noise.length; i += 65536) crypto.getRandomValues(noise.subarray(i, i + 65536));
  assert.equal((await look({ glue: noise })).blind.why, 'hidden');
  const nsis = Buffer.concat([Buffer.from('\0\0\0\0\xef\xbe\xad\xdeNullsoftInst', 'latin1'), Buffer.alloc(8192)]);
  assert.deepEqual((await look({ glue: nsis })).blind, { why: 'installer', by: 'NSIS' });
});

test('a warning still wins when part of the file is packed', async () => {
  const r = await look({ sections: ['UPX0'], text: ['Add-MpPreference', '-ExclusionPath'] });
  assert.equal(r.answer, 'stop');
  assert.equal(r.blind.why, 'packed');
});

test('a Python script inside an .exe is opened and read', async () => {
  const r = await look({ glue: python('grab', 'Add-MpPreference -ExclusionPath') });
  assert.equal(r.exe.made, 'python');
  assert.equal(r.answer, 'stop');
  assert.equal(r.found[0].seen[0].inside, 'grab.py');
  assert.equal((await look({ glue: python('hello', 'just a hello') })).answer, 'none');
  assert.equal((await look({ glue: python('pyarmor_runtime', 'x') })).blind.why, 'scrambled');
});

test('names that pretend are caught', async () => {
  assert.deepEqual(ids(await look({}, 'homework.pdf.exe')), ['fake-file-name']);
  assert.deepEqual(ids(await look({}, 'photo\u202egpj.exe')), ['fake-file-name']);
  assert.deepEqual(ids(await look({}, 'setup.v2.exe')), []);
});

test('files that are not an .exe are refused, never guessed', async () => {
  const why = async bytes => { try { await scan(bytes, 'a.exe', rules); } catch (e) { return e.why; } };
  assert.equal(await why(Buffer.from('PK\x03\x04 zip')), 'zip');
  assert.equal(await why(Buffer.from('hello')), 'type');
  assert.equal(await why(new Uint8Array()), 'empty');
  assert.equal(await why(Buffer.from('MZ')), 'broken');
});

test('a download that stopped halfway is not called clean', async () => {
  const whole = makeExe({ text: ['x'.repeat(9000)] });
  assert.equal((await scan(whole.slice(0, 4000), 'a.exe', rules)).blind.why, 'cut');
  assert.equal((await scan(whole, 'a.exe', rules)).blind, null);
});

test('a small program blown up with empty data gets a warning', async () => {
  assert.deepEqual(ids(await look({ glue: new Uint8Array(110e6) })), ['empty-filler']);
  assert.deepEqual(ids(await look({ glue: new Uint8Array(110e6).fill(7, 0, 60e6).map((x, i) => x && i & 255) })), []);
});

test('damaged files never crash it or hang it', async () => {
  const base = makeExe({ calls: { 'KERNEL32.dll': ['CreateProcessW'], 'CRYPT32.dll': ['CryptUnprotectData'] }, text: ['Login Data', 'encrypted_key'] });
  let seed = 7;
  const random = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 400; i++) {
    const b = i % 4 ? base.slice() : base.slice(0, random(base.length));
    for (let k = 0; k < 12 && b.length; k++) b[random(Math.min(b.length, 0x700))] = random(256);
    try { await scan(b, 'a.exe', rules); } catch (e) { assert.ok(e.why, e.stack); }
  }
});

// The smallest box PyInstaller could make: one script, a list, and a closing mark.
function python(name, words) {
  const data = deflateSync(Buffer.from(words)), title = Buffer.alloc(32);
  title.write(name);
  const entry = Buffer.alloc(18);
  entry.writeUInt32BE(50, 0);
  entry.writeUInt32BE(0, 4);
  entry.writeUInt32BE(data.length, 8);
  entry.writeUInt32BE(words.length, 12);
  entry[16] = 1;
  entry.write('s', 17);
  const end = Buffer.alloc(88);
  end.write('MEI\x0c\x0b\x0a\x0b\x0e', 0, 'latin1');
  end.writeUInt32BE(data.length + 50 + 88, 8);
  end.writeUInt32BE(data.length, 12);
  end.writeUInt32BE(50, 16);
  return Buffer.concat([data, entry, title, end]);
}
