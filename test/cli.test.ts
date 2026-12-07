import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/cli.ts', import.meta.url));

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}

test('CLI reports, fixes, and preserves CRLF and BOM', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ru-typograf-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'Пример текста.txt');
  const input = '\uFEFFВ архиве\r\nТариф 10%\r\n';
  writeFileSync(file, input);

  const first = run(file);
  assert.equal(first.status, 1, first.stderr);
  assert.match(first.stdout, /:1:\d+ short-word/);
  assert.match(first.stdout, /:2:\d+ unit/);
  assert.equal(readFileSync(file, 'utf8'), input);

  const fixed = run('--fix', file);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.equal(readFileSync(file, 'utf8'), '\uFEFFВ\u00a0архиве\r\nТариф 10\u00a0%\r\n');
  assert.equal(run('--check', file).status, 0);
});

test('invalid input fails before any file is rewritten', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ru-typograf-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const good = join(dir, 'good.txt');
  const bad = join(dir, 'bad.json');
  writeFileSync(good, 'В архиве');
  writeFileSync(bad, '{"bad":');
  const result = run('--fix', good, bad);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /bad\.json/);
  assert.equal(readFileSync(good, 'utf8'), 'В архиве');
  assert.equal(run('--check', '--fix', good).status, 2);
  assert.equal(run('--check', 'entry.ts').status, 2);
  assert.equal(run('--help').status, 0);
});
