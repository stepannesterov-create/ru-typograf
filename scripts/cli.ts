#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { chmodSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { formatDocument } from './document.ts';
import type { Finding } from './document.ts';

const help = [
  'Usage: node scripts/cli.ts [--check | --fix] [--] FILE ...',
  '',
  'Check UTF-8 .txt files and .json translation files. Check is the default.',
  '--fix  Write changes to the given files.',
  'Exit status: 0 clean or fixed, 1 changes needed, 2 invalid input or I/O error.',
].join('\n');

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function locations(text: string, findings: readonly Finding[]) {
  const starts = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/gu)) starts.push(match.index + match[0].length);
  let line = 0;
  return findings.map(({ offset, rule }) => {
    while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
    const column = offset - starts[line] + 1;
    return (line + 1) + ':' + column + ' ' + rule;
  });
}

function replaceFile(path: string, original: Buffer, updated: string, mode: number) {
  const temporary = join(dirname(path), '.' + basename(path) + '.' + randomUUID() + '.tmp');
  try {
    writeFileSync(temporary, updated, { encoding: 'utf8', flag: 'wx', mode });
    chmodSync(temporary, mode);
    if (!readFileSync(path).equals(original)) throw new Error('File changed during the check: ' + path);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function main(args: string[]): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      check: { type: 'boolean' },
      fix: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(help);
    return 0;
  }
  if (values.check && values.fix || !positionals.length) throw new Error(help);

  const seen = new Set<string>();
  const files = positionals.flatMap((name) => {
    const type = extname(name).toLowerCase();
    if (type !== '.json' && type !== '.txt') throw new Error('Unsupported file: ' + name);
    const path = realpathSync(name);
    if (seen.has(path)) return [];
    seen.add(path);
    const stat = statSync(path);
    if (!stat.isFile()) throw new Error('Expected a file: ' + name);

    try {
      const original = readFileSync(path);
      const source = decoder.decode(original);
      return [{ name, path, original, source, mode: stat.mode & 0o777, ...formatDocument(source, type) }];
    } catch (error) {
      throw new Error(name + ': ' + (error instanceof Error ? error.message : String(error)));
    }
  });

  const changed = files.filter(({ findings }) => findings.length);
  for (const file of changed) {
    if (values.fix) {
      replaceFile(file.path, file.original, file.text, file.mode);
      console.log('Fixed ' + file.name + ' (' + file.findings.length + ')');
    } else {
      for (const location of locations(file.source, file.findings)) {
        console.log(file.name + ':' + location);
      }
    }
  }
  if (!changed.length) console.log('No typography changes.');
  return changed.length && !values.fix ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
