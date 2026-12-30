// Every rule is tested by itself: a pretend program with its clues must set it off, and one clue less must not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRule } from '../src/check-rule.js';
import { makeExe } from '../src/example.js';
import { scan } from '../src/scan.js';
import { loadRules } from '../tools/rules.mjs';

const rules = loadRules();
const kinds = ['text', 'exact', 'calls', 'libs'];

function pretend(find, short = -1) {
  const calls = { 'KERNEL32.dll': ['ExitProcess'] }, text = [];
  find.forEach((line, i) => {
    const clues = kinds.flatMap(k => (line[k] || []).map(c => [k, c]));
    for (const [k, c] of clues.slice(0, (line.need || 1) - (i === short ? 1 : 0)))
      k === 'text' || k === 'exact' ? text.push(c) : k === 'libs' ? (calls[c] = ['Something']) : calls['KERNEL32.dll'].push(c);
  });
  return makeExe({ calls, text });
}
const ids = r => r.found.map(f => f.rule.id);

for (const rule of rules) {
  test(`rule ${rule.id}`, async () => {
    assert.ok(ids(await scan(pretend(rule.find), 'a.exe', [rule])).includes(rule.id), 'its own clues must set it off');
    for (let i = 0; i < rule.find.length; i++) {
      // One clue may hold another one inside it, so a line can still be true. Skip that case.
      const others = JSON.stringify(rule.find.filter((_, k) => k !== i)).toLowerCase();
      const line = kinds.flatMap(k => rule.find[i][k] || []);
      if ((rule.find[i].need || 1) === 1 && line.some(c => others.includes(JSON.stringify(c).slice(1, -1).toLowerCase()))) continue;
      assert.deepEqual(ids(await scan(pretend(rule.find, i), 'a.exe', [rule])), [], `line ${i + 1} must be needed`);
    }
  });
}

test('broken rules are refused with a clear reason', () => {
  const good = () => structuredClone({ ...rules.find(r => r.level === 'stop'), id: undefined });
  const why = change => { const r = good(); delete r.id; change(r); return checkRule('my-rule', r).join(' '); };
  assert.equal(why(() => {}), '');
  assert.match(why(r => { r.level = 'danger'; }), /"level" must be one of/);
  assert.match(why(r => { delete r.title; }), /needs a "title"/);
  assert.match(why(r => { r.title = 'x'.repeat(61); }), /too long/);
  assert.match(why(r => { r.why = 'This file is safe.'; }), /never say a file is safe/);
  assert.match(why(r => { r.find = [{ text: ['abc'] }]; }), /too short/);
  assert.match(why(r => { r.find = [{ text: ['one clue'] }]; }), /at least 2 clues/);
  assert.match(why(r => { r.find = [{ text: ['one clue', 'two clue'], need: 5 }]; }), /"need" must be a number/);
  assert.match(why(r => { r.find = [{ text: ['wallet.dat', 'my\\wallet.dat'], need: 2 }]; }), /count twice/);
  assert.match(why(r => { r.expected = [{ text: ['part name'], what: 'a part' }]; }), /Only a "careful" rule/);
  assert.match(why(r => { r.level = 'careful'; r.expected = [{ text: ['abc'], what: 'a part' }]; }), /"expected" must be a list/);
  assert.equal(why(r => { r.level = 'careful'; r.expected = [{ text: ['part name'], what: 'a part' }]; }), '');
  assert.match(why(r => { r.find = []; }), /at least one line/);
  assert.match(why(r => { r.finds = []; }), /typo/);
  assert.match(checkRule('My Rule', good()).join(' '), /small letters/);
  for (const junk of [null, [], 5, 'x', {}]) assert.ok(checkRule('x', junk).length);
});
