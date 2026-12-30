// File endings live in src/file-types.js only, so that two lists can never disagree again.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { commandName, FILE_TYPES, isType, lastPart } from '../src/file-types.js';

const all = Object.values(FILE_TYPES).flat(), root = new URL('../', import.meta.url);

/** Finds patterns like \\.(bat|cmd) and lists like ['.bat', '.cmd'] with two or more known endings. */
function typedLists(code) {
  const known = words => words.filter(w => all.includes(w.toLowerCase().replace(/[?]/g, ''))).length > 1;
  const patterns = [...code.matchAll(/\\\.\((?:\?:)?([\w?|]+)\)/g)].filter(m => known(m[1].split('|')));
  const lists = [...code.matchAll(/(?:(['"`])\.?\w+\1\s*,\s*)+(['"`])\.?\w+\2/g)].filter(m => known([...m[0].matchAll(/['"`]\.?(\w+)['"`]/g)].map(w => w[1])));
  return [...patterns, ...lists].map(m => m[0]);
}

test('no list of file endings is typed outside src/file-types.js', () => {
  assert.deepEqual(typedLists("/\\.(exe|dll)$/i"), ['\\.(exe|dll)']);
  assert.equal(typedLists("['.bat', '.cmd']").length, 1);
  assert.equal(typedLists("['curl', 'wget']").length, 0);
  for (const file of ['build.mjs', ...['src', 'tools'].flatMap(d => readdirSync(new URL(d, root)).map(f => `${d}/${f}`))]) {
    if (!/js$/.test(file) || file === 'src/file-types.js') continue;
    assert.deepEqual(typedLists(readFileSync(new URL(file, root), 'utf8')), [], `${file} has its own list. Use isType from src/file-types.js.`);
  }
});

test('an ending is in one group only', () => {
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.every(e => /^[a-z0-9]+$/.test(e)));
});

test('names are read the way Windows reads them', () => {
  assert.ok(isType('C:\\a.b\\Setup.EXE', 'program'));
  assert.ok(isType('box.zip › run.hta', 'shellScript', 'windowsScript'));
  assert.ok(!isType('exe', 'program') && !isType('', 'program') && !isType('a.exe.txt', 'program'));
  assert.equal(commandName('PowerShell.exe'), 'PowerShell');
  assert.equal(commandName('install.sh'), 'install.sh');
  assert.equal(lastPart('C:\\Games\\a.exe'), 'a.exe');
  assert.equal(lastPart('bash/'), '');
});
