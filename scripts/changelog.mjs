// Keeps CHANGELOG.md and the website's changelog page up to date.
// .github/workflows/changelog.yml runs this on every push and release.
//
//   node scripts/changelog.mjs collect                  add notes from new commits to Unreleased
//   node scripts/changelog.mjs release <tag> <date>     move Unreleased under the tag's version
//   node scripts/changelog.mjs page <output.html>       write the website page
//
// A commit adds to the changelog with lines like these in its message:
//   Changelog-New: Dark mode for the settings page.
//   Changelog-Improved: ...
//   Changelog-Fixed: ...
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TYPES = ['New', 'Improved', 'Fixed'];
const FILE = 'CHANGELOG.md';
const REPO = 'https://github.com/jaxonashton/GPG-for-Gmail';
const SITE = 'https://jaxonashton.github.io/apps';
const MARKER = /<!-- changelog:through ([0-9a-f]+) -->/;

/** Finds the changelog lines in one commit message. Indented lines continue the one above. */
export function parseNotes(message) {
  const notes = [];
  let current = null;
  for (const line of message.split(/\r?\n/)) {
    const match = line.match(/^Changelog-(New|Improved|Fixed):\s*(.*)$/i);
    if (match) {
      const type = TYPES.find((t) => t.toLowerCase() === match[1].toLowerCase());
      current = { type, text: match[2].trim() };
      notes.push(current);
    } else if (current && /^\s+\S/.test(line)) {
      current.text = `${current.text} ${line.trim()}`.trim();
    } else {
      current = null;
    }
  }
  return notes.filter((note) => note.text);
}

/** Splits the file into the text above the first section, and the sections. */
export function parse(markdown) {
  const [head, ...parts] = markdown.split(/^## /m);
  const sections = parts.map((part) => {
    const [title, ...lines] = part.split('\n');
    const [name, date = ''] = title.trim().split(' - ');
    const section = { name, date, notes: [] };
    let type = null;
    for (const line of lines) {
      if (line.startsWith('### ')) type = line.slice(4).trim();
      else if (line.startsWith('- ')) section.notes.push({ type, text: line.slice(2).trim() });
      else if (/^\s+\S/.test(line) && section.notes.length) section.notes.at(-1).text += ` ${line.trim()}`;
    }
    for (const note of section.notes) {
      if (!TYPES.includes(note.type)) throw new Error(`"${name}": use only ${TYPES.join(', ')} headings`);
    }
    return section;
  });
  if (sections[0]?.name !== 'Unreleased') throw new Error(`${FILE} must start with an Unreleased section`);
  return { head, sections };
}

export function format({ head, sections }) {
  const body = sections.map(({ name, date, notes }) => {
    const blocks = [`## ${name}${date ? ` - ${date}` : ''}`];
    for (const type of TYPES) {
      const items = notes.filter((note) => note.type === type);
      if (items.length) blocks.push(`### ${type}`, items.map((note) => `- ${note.text}`).join('\n'));
    }
    return blocks.join('\n\n');
  });
  return `${head.trimEnd()}\n\n${body.join('\n\n')}\n`;
}

/** Adds notes to Unreleased, skipping any that are already there. */
export function addNotes(log, notes) {
  const unreleased = log.sections[0].notes;
  let added = 0;
  for (const note of notes) {
    if (unreleased.some((n) => n.type === note.type && n.text === note.text)) continue;
    unreleased.push(note);
    added++;
  }
  return added;
}

/** Moves Unreleased under a version. Notes from commits after the tag stay in Unreleased. */
export function release(log, tag, date, laterNotes = []) {
  const name = tag.replace(/^v/, '');
  if (log.sections.some((section) => section.name === name)) return false;
  const isLater = (note) => laterNotes.some((n) => n.type === note.type && n.text === note.text);
  const { notes } = log.sections[0];
  log.sections[0].notes = notes.filter(isLater);
  log.sections.splice(1, 0, { name, date, notes: notes.filter((note) => !isLater(note)) });
  return true;
}

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inline = (text) => escape(text)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');

function longDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
}

/** Renders the page, styled to match the app's main page. */
export function renderPage({ sections }) {
  const shown = sections.filter((section) => section.name !== 'Unreleased' || section.notes.length);
  const latest = sections.find((section) => section.name !== 'Unreleased')?.name;
  const entries = shown.map(({ name, date, notes }) => {
    const unreleased = name === 'Unreleased';
    const badge = unreleased ? ' <span class="tag r">In development</span>' : name === latest ? ' <span class="tag">Latest</span>' : '';
    const meta = unreleased
      ? 'Not in a download yet'
      : `${date ? `<time datetime="${escape(date)}">${longDate(date)}</time> · ` : ''}<a href="${REPO}/releases/tag/v${escape(name)}">Release on GitHub</a>`;
    const lists = TYPES.map((type) => {
      const items = notes.filter((note) => note.type === type);
      if (!items.length) return '';
      return `<h3 class="${type.toLowerCase()}">${type}</h3>\n<ul>\n${items.map((note) => `<li>${inline(note.text)}</li>`).join('\n')}\n</ul>\n`;
    }).join('');
    return `<article>\n<h2>${unreleased ? 'Unreleased' : `Version ${escape(name)}`}${badge}</h2>\n<p class="meta">${meta}</p>\n${lists || '<p>No user-facing changes were noted for this build.</p>\n'}</article>`;
  });
  const description = 'What each build of GPG for Gmail added, improved and fixed.';
  const link = 'style="color:#A8A9B0;text-decoration:underline;font-weight:400"';
  return `<!doctype html>
<!-- Generated from CHANGELOG.md in ${REPO}. Edits made here are overwritten. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Changelog | GPG for Gmail</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${SITE}/gpg-for-gmail/changelog">
<link rel="icon" type="image/png" sizes="32x32" href="${SITE}/img/favicon-gpg-32.png">
<link rel="apple-touch-icon" href="${SITE}/img/apple-touch-gpg.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="JFMedia App Studio">
<meta property="og:title" content="Changelog | GPG for Gmail">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${SITE}/gpg-for-gmail/changelog">
<meta property="og:image" content="${SITE}/img/og-gpg.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0c0b11">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap">
<style>
body{margin:0;background:#0E0F12;color:#F2F1EE;font-family:Lato,system-ui,sans-serif}
a{color:#6FE3FF}a:hover{color:#B8F1FF}
header{max-width:1160px;margin:0 auto;padding:20px 32px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:#F2F1EE;font:900 20px/1 Lato,system-ui,sans-serif;letter-spacing:-0.02em}
.brand:hover{color:#fff}
.brand img{width:40px;height:40px;border-radius:10px;display:block}
.back{text-decoration:none;color:#A8A9B0;font-size:15px;padding:14px 4px}
.back:hover{color:#F2F1EE}
main{max-width:820px;margin:0 auto;padding:56px 32px 64px}
h1{margin:0 0 16px;font:900 64px/1.02 Lato,system-ui,sans-serif;letter-spacing:-0.045em}
h2{margin:0;font:900 26px/1.25 Lato,system-ui,sans-serif;letter-spacing:-0.02em}
h3{margin:22px 0 8px;font:700 13px/1 Lato,system-ui,sans-serif;letter-spacing:0.14em;text-transform:uppercase}
h3.new{color:#19d9ff}h3.improved{color:#C9C2FF}h3.fixed{color:#8FE0B0}
p{font-size:17px;line-height:1.65;color:#A9ABB5;margin:0}
.lede{font-size:21px;color:#C9CBD3}
.meta{font-size:15px;margin-top:4px}
article{background:#15171C;border:1px solid #262930;border-radius:20px;padding:28px;margin-top:24px}
ul{margin:0;padding-left:20px;color:#C9CBD3;font-size:17px;line-height:1.6}
li+li{margin-top:6px}
code{font:400 0.92em ui-monospace,SFMono-Regular,Menlo,monospace;background:#1B1E25;border-radius:6px;padding:2px 6px;color:#E4E6EC}
.tag{display:inline-block;margin-left:8px;padding:3px 10px;border:1px solid #3A3C44;border-radius:999px;font:700 12px/1.4 Lato,system-ui,sans-serif;letter-spacing:0.02em;color:#A8A9B0;vertical-align:middle}
.tag.r{border-color:#8a7bff;color:#C9C2FF}
footer{max-width:1160px;margin:0 auto;padding:28px 32px 48px;border-top:1px solid #262930;display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;font-size:14px;line-height:1.5;color:#A8A9B0}
footer div{display:flex;flex-wrap:wrap;gap:20px}
@media (max-width:820px){h1{font-size:48px}}
</style>
<script src="https://analytics.ahrefs.com/analytics.js" data-key="YI5WWChBziEVMXxw/VDbDQ" async></script>
</head>
<body>
<header>
<a class="brand" href="./"><img src="img/icon.png" alt="">GPG for Gmail</a>
<a class="back" href="./#roadmap">&larr; Back to Roadmap</a>
</header>
<main>
<h1>Changelog</h1>
<p class="lede">${description} Newest first.</p>
${entries.join('\n')}
</main>
<footer>
<span>© 2026 <a href="https://jaxonfox.media" ${link}>JFMedia</a></span>
<div>
<a href="${SITE}/privacy/" ${link}>Privacy Policy</a>
<a href="${SITE}/terms/" ${link}>Terms of Service</a>
<a href="${SITE}/contact/" ${link}>Contact</a>
</div>
</footer>
</body>
</html>
`;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

function notesBetween(from, to) {
  return git('log', '--reverse', '--format=%B%x00', `${from}..${to}`).split('\0').flatMap(parseNotes);
}

function main([command, ...args]) {
  const markdown = readFileSync(FILE, 'utf8');
  const log = parse(markdown);
  if (command === 'collect') {
    const from = log.head.match(MARKER)?.[1];
    if (!from) throw new Error(`${FILE} has no "changelog:through" marker`);
    const added = addNotes(log, notesBetween(from, 'HEAD'));
    // The marker only moves when something was added, so other pushes leave the file alone.
    if (added) {
      log.head = log.head.replace(MARKER, `<!-- changelog:through ${git('rev-parse', 'HEAD').trim()} -->`);
      writeFileSync(FILE, format(log));
    }
    console.log(`Added ${added} changelog note(s)`);
  } else if (command === 'release') {
    const [tag, date] = args;
    if (!/^v\d+(\.\d+)+$/.test(tag ?? '') || !/^\d{4}-\d\d-\d\d$/.test(date ?? '')) {
      throw new Error('Usage: changelog.mjs release v1.2.3 2026-01-31');
    }
    const moved = release(log, tag, date, notesBetween(tag, 'HEAD'));
    if (moved) writeFileSync(FILE, format(log));
    console.log(moved ? `Moved Unreleased to ${tag}` : `${tag} is already in ${FILE}`);
  } else if (command === 'page' && args[0]) {
    writeFileSync(args[0], renderPage(log));
    console.log(`Wrote ${args[0]}`);
  } else {
    throw new Error('Usage: changelog.mjs collect | release <tag> <date> | page <output.html>');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
