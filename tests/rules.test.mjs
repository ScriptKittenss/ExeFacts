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

test('a weaker twin points to a real rule, and is only shown when the strong one is not there', async () => {
  const twins = rules.filter(r => r.unless);
  assert.ok(twins.length >= 2);
  for (const twin of twins) {
    const strong = rules.find(r => r.id === twin.unless);
    assert.equal(strong?.level, 'stop', twin.id);
    const weak = await scan(pretend(twin.find), 'a.exe', rules), full = await scan(pretend(strong.find), 'a.exe', rules);
    assert.deepEqual([weak.answer, ids(weak).includes(twin.id)], ['careful', true]);
    assert.deepEqual([full.answer, ids(full).includes(twin.id), ids(full).includes(strong.id)], ['stop', false, true]);
  }
});

// The words that real files of Windows 10 and Windows Server 2022 have. They look at these settings or open these tools, and that is their job.
test('the words in Windows system files are never a strong sign', async () => {
  const files = {
    'shell32.dll': ['ComputerDefaults.exe', 'eventvwr.exe', 'sdclt.exe', 'DelegateExecute', 'shell\\open\\command'],
    'mmc.exe': ['mscfile\\shell\\open\\command', 'mmc.exe'],
    'explorer.exe': ['DisableTaskMgr', 'Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System'],
    'regedit.exe': ['DisableRegistryTools', 'Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', 'REG_DWORD'],
    'wscapi.dll': ['SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Real-time Protection', 'DisableRealtimeMonitoring', 'DisableAntiSpyware'],
  };
  for (const [name, text] of Object.entries(files)) assert.notEqual((await scan(makeExe({ text }), name, rules)).answer, 'stop', name);
});

test('the real tricks are still a strong sign', async () => {
  const tricks = [
    { text: ['Software\\Classes\\ms-settings\\shell\\open\\command', 'DelegateExecute', 'C:\\Windows\\System32\\fodhelper.exe'] },
    { text: ['Software\\Classes\\ms-settings', 'ComputerDefaults.exe'] },
    { text: ['Software\\Classes\\mscfile\\shell\\open\\command', 'eventvwr.exe'] },
    { text: ['Software\\Classes\\Folder\\shell\\open\\command', 'DelegateExecute', 'sdclt.exe'] },
    { text: ['Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', 'DisableTaskMgr', 'DisableRegistryTools'] },
    { text: ['reg add HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System /v DisableTaskMgr /t REG_DWORD /d 1 /f'] },
    { text: ['powershell Set-MpPreference -DisableRealtimeMonitoring $true'] },
    { text: ['reg add "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" /v DisableAntiSpyware /d 1'] },
  ];
  for (const t of tricks) assert.equal((await scan(makeExe(t), 'a.exe', rules)).answer, 'stop', t.text[0]);
  const net = { calls: { 'KERNEL32.dll': ['CreateSubKey'] } };
  assert.equal((await scan(makeExe({ ...net, text: ['SOFTWARE\\Policies\\Microsoft\\Windows Defender', 'DisableAntiSpyware'] }), 'a.exe', rules)).answer, 'stop');
});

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
