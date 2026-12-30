// The page is all files joined together, so two parts must not use the same name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
