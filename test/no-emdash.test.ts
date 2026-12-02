import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scan } from 'charcheck';
import config from '../charcheck.config.ts';

const REPO_ROOT = join(import.meta.dirname, '..');

// The same config the CLI reads, so `pnpm test` and `pnpm run lint:text` cannot enforce
// different rules.
test('no em dashes in tracked source, docs, or rendered labels', async () => {
  const findings = await scan({ root: REPO_ROOT, rules: config.rules, ignore: config.ignore });
  const report = findings.map((f) => `${f.file}:${f.line}:${f.column}  ${f.message}`).join('\n');
  assert.equal(findings.length, 0, `Em dashes (U+2014) are not allowed:\n${report}`);
});

test('scanner reports em dashes it finds', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'emdash-'));
  try {
    const em = String.fromCharCode(0x2014);
    writeFileSync(join(dir, 'clean.ts'), 'const a = "plain - hyphen";\n');
    writeFileSync(join(dir, 'dirty.md'), `line one\nheader ${em} suffix\n`);
    writeFileSync(join(dir, 'binary.xlsx'), `ignored ${em} not text`);
    const findings = await scan({ root: dir, rules: config.rules, ignore: config.ignore });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]!.file, 'dirty.md');
    assert.equal(findings[0]!.line, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
