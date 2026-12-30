// What a program says about itself, and what it was made with. None of it may change the answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRule } from '../src/check-rule.js';
import { makeExample, makeExe } from '../src/example.js';
import { clean, iconOf, resources, signerOf, versionTexts } from '../src/about.js';
import { readHeaders } from '../src/reader.js';
import { scan } from '../src/scan.js';
import { loadRules } from '../tools/rules.mjs';

const rules = loadRules(), tools = loadRules('tools');
const look = async (what, name = 'a.exe') => scan(makeExe(what), name, rules, undefined, {}, [], tools);
const about = async (what, name) => (await look(what, name)).exe.about[0];
const names = a => a.tools.map(t => t.name + (t.version ? ' ' + t.version : ''));

test('it reads the name, the version and the maker', async () => {
  const a = await about({ version: { ProductName: 'Mein Öl', ProductVersion: '1.2.3', CompanyName: '小猫 Ltd', FileDescription: 'Does things', LegalCopyright: '© 2026' } });
  assert.deepEqual([a.name, a.version, a.company, a.what, a.copyright], ['Mein Öl', '1.2.3', '小猫 Ltd', 'Does things', '© 2026']);
  assert.equal(a.signer, null);
});

test('a program with no facts still gets a report', async () => {
  const a = await about({ calls: { 'KERNEL32.dll': ['ExitProcess'] } });
  assert.deepEqual([a.name, a.company, a.icon, a.date, a.tools, a.dlls], ['', '', null, 'none', [], ['kernel32.dll']]);
});

test('text from a file can not hide or turn around', () => {
  assert.equal(clean('a\u202egpj.exe\n\0 b'), 'a gpj.exe b');
  assert.equal(clean('x'.repeat(500)).length, 200);
});

test('the icon comes out as a picture, and a huge one is left out', async () => {
  const png = (w, h) => { const b = Buffer.alloc(64); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const icon = p => { const b = makeExe({ icon: p }), exe = readHeaders(b); return iconOf(b, resources(b, exe)); };
  assert.equal(icon(png(48, 48)).type, 'image/png');
  assert.deepEqual([...icon(png(48, 48)).bytes], [...png(48, 48)]);
  assert.equal(icon(png(30000, 30000)), null);
  const ico = icon(Buffer.alloc(80, 1));
  assert.equal(ico.type, 'image/x-icon');
  assert.equal(ico.bytes.length, 102);
});

// Each rule for a tool, tested by itself: the shortest text that fits its pattern, and one line less
const SAMPLE = {
  delphi: 'Embarcadero Delphi for Win32 compiler version 35.0 (28.0.1)', 'free-pascal': 'FPC 3.2.2 [2021/05/16]', electron: 'Electron/28.1.0', 'qt-inside': 'Qt 5.15.2 (x86_64-little', unreal: '++UE5+Release-5.3', nsis: 'Nullsoft Install System v3.08',
  'inno-setup': 'Inno Setup Setup Data (6.1.0)', openssl: 'OpenSSL 3.0.2 15 Mar 2022', zlib: ' deflate 1.2.11 Copyright', libcurl: 'libcurl/8.1.0', lua: 'Lua 5.4.6  Copyright', libpng: 'libpng version 1.6.40', gcc: 'GCC: (GNU) 13.2.0', clang: 'clang version 17.0.6',
};
for (const rule of tools) {
  test(`tool ${rule.name} (${rule.id})`, async () => {
    const pretend = skip => {
      const what = { text: [], calls: { 'KERNEL32.dll': ['ExitProcess'] }, sections: ['.text'] };
      rule.find.forEach((line, i) => {
        if (i === skip) return;
        if (line.text) what.text.push(rule.version && line.text.some(t => SAMPLE[rule.id].startsWith(t)) ? SAMPLE[rule.id] : line.text[0]);
        else if (line.sections) what.sections.push(line.sections[0]);
        else what.calls[line.libs[0].replace('*', 'x')] = ['Something'];
      });
      return what;
    };
    const has = async what => { const { exe } = await scan(makeExe(what), 'a.exe', [], undefined, {}, [], [rule]); return [...exe.about[0].tools, ...exe.about[0].parts].some(t => t.name === rule.name); };
    if (rule.kind !== 'compiler') assert.ok(await has(pretend(-1)), 'its own words must find it');
    for (let i = 0; i < rule.find.length; i++) assert.ok(!await has(pretend(i)), `line ${i + 1} must be needed`);
    assert.equal(!!rule.version, rule.id in SAMPLE, 'a rule with a pattern needs an example in this test');
  });
}

test('versions are shown the way people know them', async () => {
  assert.deepEqual(names(await about({ text: [SAMPLE.delphi] })), ['Delphi 11']);
  assert.deepEqual(names(await about({ text: [SAMPLE.electron] })), ['JavaScript', 'Electron 28.1.0']);
  assert.deepEqual(names(await about({ text: [SAMPLE['inno-setup']] })), ['Inno Setup 6.1.0 or newer']);
});

test('a program that only talks about a tool is not made with it', async () => {
  for (const text of ['GDScript (Godot Engine)', 'Electron/', 'Qt 6.13 or newer', 'needs OpenSSL 3.0 or later', 'Nullsoft Install System ', 'libcurl/the SSL library', 'Lua 5.1 is old', 'clang version (\\d+)'])
    assert.deepEqual(names(await about({ text: [text] })), [], text);
});

test('Go writes its version and all its libraries into a program', async () => {
  const s = t => { const b = Buffer.from(t), n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [n] : [n & 127 | 128, n >> 7]), b]); };
  const head = Buffer.alloc(32); head.write('\xff Go buildinf:', 'latin1'); head[14] = 8; head[15] = 2;
  const list = 'x'.repeat(16) + 'path\texample.com/tool\nmod\texample.com/tool\tv1.4.0\t\ndep\tfyne.io/fyne/v2\tv2.4.0\th1:a=\ndep\texample.com/other\tv0.1.0\nbuild\tvcs.time=2026-01-02T03:04:05Z\n' + 'x'.repeat(16);
  const a = await about({ glue: Buffer.concat([head, s('go1.22.1'), s(list)]) });
  assert.deepEqual(names(a), ['Go 1.22.1', 'Fyne']);
  assert.deepEqual([a.version, a.source, a.libs.list.length, new Date(a.codeDate).toISOString()], ['1.4.0', 'example.com/tool', 2, '2026-01-02T03:04:05.000Z']);
  assert.deepEqual(names(await about({ glue: Buffer.from('\0\xff Go buildinf:\0 nothing real', 'latin1') })), []);
});

test('Rust leaves the paths of its libraries', async () => {
  const text = ['/rustc/051478957371ee0084a7c0913941d2a8c4757bb9/library\\std\\src\\rt.rs', 'C:\\Users\\me\\.cargo\\registry\\src\\index.crates.io-6f17d22bba15001f\\tauri-1.7.1\\src\\app.rs', '/home/me/.cargo/registry/src/index.crates.io-6f17d22bba15001f/serde_json-1.0.120/src/de.rs'];
  const a = await about({ text });
  assert.deepEqual(names(a), ['Rust 1.80.0', 'Tauri']);
  assert.deepEqual(a.libs.list, [{ name: 'serde_json', version: '1.0.120' }, { name: 'tauri', version: '1.7.1' }]);
});

test('Rust is known by the Windows functions that it needs, when all of its words are cut out', async () => {
  const needs = { 'kernel32.dll': ['SetThreadStackGuarantee'], 'ntdll.dll': ['NtWriteFile', 'RtlNtStatusToDosError'] };
  const a = await about({ calls: needs });
  assert.deepEqual([names(a), a.tools[0].guess], [['Rust'], true]);
  for (const lib of Object.keys(needs)) assert.deepEqual(names(await about({ calls: { ...needs, [lib]: ['Something'] } })), []);
});

test('the hidden list of Microsoft’s tools does not tell C++ from Rust when another compiler helped', async () => {
  const list = async (others, linker = 14) => {
    const b = makeExe({}), v = new DataView(b.buffer), key = 0x12345678, at = 0x40;
    b.copyWithin(0x100, 0x80, 0x400); v.setUint32(0x3c, 0x100, true); b[0x100 + 26] = linker;
    [0x536e6144, 0, 0, 0, 0x01058000, 9, others ? 0 : 0x01028000, 4].forEach((x, i) => v.setUint32(at + i * 4, (x ^ key) >>> 0, true));
    b.set(Buffer.from('Rich'), at + 32); v.setUint32(at + 36, key, true);
    return (await scan(b, 'a.exe', [], undefined, {}, [], tools)).exe.about[0].tools.filter(t => t.kind === 'language').map(t => t.name)[0];
  };
  assert.equal(await list(false), 'C or C++');
  assert.equal(await list(true), 'C, C++ or Rust');
  assert.equal(await list(true, 12), 'C or C++'); // older than Rust for these tools
});

test('a name in look-alike letters is a warning sign, and names in other languages are not', async () => {
  const signs = async name => (await look({ version: { ProductName: name } })).found.map(f => f.rule.id);
  for (const name of ['\u{1d5af}aypal', 'G\u043e\u043egle']) assert.deepEqual(await signs(name), ['look-alike-letters'], name);
  for (const name of ['Paypal', 'μTorrent', 'Яндекс Браузер', 'Браузер Chrome', '微信', 'Café']) assert.deepEqual(await signs(name), [], name);
});

test('dates that are not real are not shown as real', async () => {
  const dated = stamp => { const b = makeExe({}); new DataView(b.buffer).setUint32(0x88, stamp, true); return scan(b, 'a.exe', []).then(r => r.exe.about[0].date); };
  assert.equal(await dated(Date.UTC(2024, 5) / 1000), 'fine');
  assert.equal(await dated(0x2a425e19), 'delphi');
  assert.equal(await dated(0xf0000000), 'odd');
  assert.equal(await dated(0), 'none');
});

test('for an installer, it is about the app in it, not about its helpers', async () => {
  const zip = files => { // a ZIP with nothing packed smaller
    const parts = [], list = []; let at = 0;
    for (const [name, data] of files) {
      const n = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
      parts.push(h, n, data); list.push(c, n); at += 30 + n.length + data.length;
    }
    const size = list.reduce((n, b) => n + b.length, 0), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(size, 12); e.writeUInt32LE(at, 16);
    return Buffer.concat([...parts, ...list, e]);
  };
  const app = makeExe({ version: { ProductName: 'Paint Box' }, text: [SAMPLE.electron] }), helper = makeExe({ version: { ProductName: 'Paint Box' }, glue: Buffer.alloc(90000, 'ab') });
  const box = zip([['Uninstall Paint Box.exe', helper], ['Paint Box.exe', app], ['crash-reporter.exe', helper]]);
  const inZip = (await scan(new Uint8Array(box), 'paint-box-1.0.zip', rules, undefined, {}, [], tools)).exe.about;
  assert.deepEqual([inZip.length, inZip[0].role, inZip[0].file, inZip[0].sure], [1, 'app', 'Paint Box.exe', true]);
  const [first, second] = (await look({ version: { ProductName: 'Paint Box Setup' }, text: [SAMPLE.nsis], glue: box }, 'paint-setup.exe')).exe.about;
  assert.deepEqual([first.role, names(first), second.role, names(second)], ['app', ['JavaScript', 'Electron 28.1.0'], 'installer', ['NSIS 3.08']]);
});

test('nothing here changes the answer', async () => {
  const bytes = makeExample(), without = await scan(bytes, 'a.exe', rules), all = await scan(bytes, 'a.exe', rules, undefined, {}, [], tools);
  assert.deepEqual([all.answer, all.found], [without.answer, without.found]);
  const nice = await look({ version: { ProductName: 'Windows', CompanyName: 'Microsoft Corporation' }, text: tools.filter(t => t.kind !== 'installer' && t.id !== 'autoit').flatMap(t => SAMPLE[t.id] || t.find.flatMap(l => l.text || [])) });
  assert.equal(nice.answer, 'none');
});

test('damaged programs never break it', async () => {
  const good = makeExe({ version: { ProductName: 'A', CompanyName: 'B' }, icon: Buffer.alloc(80, 7), text: Object.values(SAMPLE) });
  let seed = 5;
  const random = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff, (seed >> 8) % n);
  for (let i = 0; i < 300; i++) {
    const b = good.slice(0, i % 3 ? good.length : 512 + random(good.length - 512));
    for (let k = 0; k < 12; k++) b[0x84 + random(b.length - 0x84)] = random(256);
    const v = new DataView(b.buffer); if (i % 4 === 0) { v.setUint32(0x98 + 112 + 32, random(b.length), true); v.setUint32(0x98 + 112 + 36, 300, true); }
    try { await scan(b, 'a.exe', rules, undefined, {}, [], tools); } catch (e) { assert.ok(e.why, e.stack); }
    try { const exe = readHeaders(b), list = resources(b, exe); versionTexts(b, list); iconOf(b, list); signerOf(b, exe); } catch (e) { assert.ok(e instanceof RangeError || /PE header/.test(e.message), e.stack); }
  }
});

test('broken tool rules are refused with a clear reason', () => {
  const why = change => { const r = structuredClone(tools.find(r => r.id === 'electron')); delete r.id; change(r); return checkRule('my-tool', r).join(' '); };
  assert.equal(why(() => {}), '');
  assert.match(why(r => { r.kind = 'thing'; }), /"kind" must be one of/);
  assert.match(why(r => { delete r.says; }), /needs a "says"/);
  assert.match(why(r => { r.says = 'It is safe.'; }), /never say/);
  assert.match(why(r => { r.version = '('; }), /not a correct pattern/);
  assert.match(why(r => { r.find = [{ calls: ['Sleep'] }]; }), /don't know the word "calls"/);
  assert.match(why(r => { r.find = [{ text: ['abc'] }]; }), /too short/);
  assert.match(why(r => { r.level = 'stop'; }), /typo/);
});
