// The page is all files joined together, so two parts must not use the same name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the joined page has no script error and stays locked', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(page, /connect-src 'none'/);
  assert.doesNotMatch(page, /\{\{\w+\}\}/);
  const folder = mkdtempSync(join(tmpdir(), 'page-'));
  try {
    writeFileSync(join(folder, 'page.mjs'), page.match(/<script type="module">([\s\S]*?)<\/script>/)[1]);
    execFileSync(process.execPath, ['--check', join(folder, 'page.mjs')], { stdio: 'pipe' });
  } finally { rmSync(folder, { recursive: true }); }
});

test('index.html is up to date', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../build.mjs', import.meta.url)), '--check'], { stdio: 'pipe' });
});

test('"Report a wrong result" opens a form that is really there', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  for (const kind of ['file', 'command']) {
    assert.match(app, new RegExp(`wrongForm\\(.*'${kind}'`));
    assert.match(readFileSync(new URL(`../.github/ISSUE_TEMPLATE/wrong-${kind}.yml`, import.meta.url), 'utf8'), /^name: Wrong answer on a /);
  }
});

test('a video comes from the page itself, and only when someone presses play', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(page, /media-src 'self';/);
  const tags = page.match(/<video[^>]*>/g);
  const list = JSON.parse(readFileSync(new URL('../videos/list.json', import.meta.url), 'utf8'));
  assert.equal(tags.length, list.length);
  for (const [i, { file, seconds }] of list.entries()) {
    assert.match(tags[i], new RegExp(`src="videos/${file}\\.mp4" poster="data:image/webp`));
    assert.match(tags[i], /preload="none"/);
    assert.doesNotMatch(tags[i], /autoplay/);
    const at = end => new URL(`../videos/${file}.${end}`, import.meta.url);
    assert.ok(statSync(at('mp4')).size < 6e6 && statSync(at('webp')).size < 40e3);
    const start = readFileSync(at('mp4')).subarray(0, 4096).toString('latin1');
    assert.ok(start.includes('moov'), 'the list of the video comes first, so that it can start before all of it is loaded');
    const times = [...readFileSync(at('vtt'), 'utf8').matchAll(/(\d+):(\d+):([\d.]+)/g)].map(([, h, m, s]) => h * 3600 + m * 60 + +s);
    assert.ok(times.length > 2 && times.every((t, n) => t <= seconds && (!n || t > times[n - 1])));
  }
});
