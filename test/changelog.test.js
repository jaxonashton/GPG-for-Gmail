import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, parse, parseNotes, renderPage } from '../scripts/changelog.mjs';

const script = fileURLToPath(new URL('../scripts/changelog.mjs', import.meta.url));

test('reads changelog lines from a commit message', () => {
  const message = `Add things

Changelog-New: Encrypt files
  to attach.
changelog-fixed: A bug.
Changelog-Other: ignored
Co-Authored-By: Someone <a@example.com>`;
  assert.deepEqual(parseNotes(message), [
    { type: 'New', text: 'Encrypt files to attach.' },
    { type: 'Fixed', text: 'A bug.' },
  ]);
});

test('the real CHANGELOG.md survives a parse and format round trip', () => {
  const markdown = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  assert.equal(format(parse(markdown)), markdown);
});

test('the page escapes HTML and hides an empty Unreleased section', () => {
  const log = parse('# C\n\n## Unreleased\n\n## 1.0.0 - 2026-01-02\n\n### Fixed\n\n- No <script> & `code`\n');
  const page = renderPage(log);
  assert.match(page, /No &lt;script&gt; &amp; <code>code<\/code>/);
  assert.match(page, /January 2, 2026/);
  assert.match(page, /<span class="tag fixed">Fixed<\/span>/);
  assert.doesNotMatch(page, /Unreleased/);
});

test('collects pushed commits, then moves them under a release', () => {
  const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
  const commit = (message) => git('commit', '-q', '--allow-empty', '-m', message);
  const run = (...args) => execFileSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
  const read = () => readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
  try {
    git('init', '-q');
    commit('start');
    const start = git('rev-parse', 'HEAD').trim();
    writeFileSync(join(dir, 'CHANGELOG.md'), `# C\n\n<!-- changelog:through ${start} -->\n\n## Unreleased\n`);

    const before = read();
    commit('Edit README');
    run('collect');
    assert.equal(read(), before, 'a push without notes changes nothing');

    commit('A\n\nChangelog-New: Feature A.');
    run('collect');
    const once = read();
    assert.match(once, /### New\n\n- Feature A\./);
    run('collect');
    assert.equal(read(), once, 'a rerun adds nothing');

    git('tag', 'v1.1.0');
    commit('B\n\nChangelog-Fixed: Bug B.');
    run('collect');
    run('release', 'v1.1.0', '2026-01-02');
    const { sections } = parse(read());
    assert.deepEqual(sections.map((s) => [s.name, s.notes.map((n) => n.text)]), [
      ['Unreleased', ['Bug B.']],
      ['1.1.0', ['Feature A.']],
    ]);
    const released = read();
    run('release', 'v1.1.0', '2026-01-02');
    assert.equal(read(), released, 'releasing twice changes nothing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the page turns https links into real links, and nothing else', () => {
  const page = renderPage(parse('# C\n\n## Unreleased\n\n### New\n\n- In the [Store](https://example.com/a?b=1&c=2). [Bad](javascript:alert(1))\n'));
  assert.match(page, /In the <a href="https:\/\/example\.com\/a\?b=1&amp;c=2">Store<\/a>\./);
  assert.match(page, /\[Bad\]\(javascript:alert\(1\)\)/);
});
