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

/** Renders the page in the same layout as Crescendo's changelog, in this app's colors. */
export function renderPage({ sections }) {
  const shown = sections.filter((section) => section.name !== 'Unreleased' || section.notes.length);
  const latest = sections.find((section) => section.name !== 'Unreleased')?.name;
  const entries = shown.map(({ name, date, notes }) => {
    const unreleased = name === 'Unreleased';
    const meta = [`<h2 class="ver">${escape(name)}</h2>`];
    if (unreleased) meta.push('<div class="date">Not released yet</div>', '<div class="latest">In development</div>');
    else {
      if (date) meta.push(`<div class="date"><time datetime="${escape(date)}">${longDate(date)}</time></div>`);
      meta.push(`<div class="date"><a href="${REPO}/releases/tag/v${escape(name)}">Release on GitHub</a></div>`);
      if (name === latest) meta.push('<div class="latest">Latest</div>');
    }
    const items = TYPES.flatMap((type) => notes.filter((note) => note.type === type))
      .map(({ type, text }) => `<li><span class="tag ${type.toLowerCase()}">${type}</span><span class="txt">${inline(text)}</span></li>`);
    const list = items.length ? `<ul class="items">\n${items.join('\n')}\n</ul>` : '<p class="none">No user-facing changes were noted for this build.</p>';
    return `<li class="entry"><div class="meta">${meta.join('')}</div>${list}</li>`;
  });
  const title = 'Changelog — GPG for Gmail';
  const description = 'What’s new in GPG for Gmail, the browser extension that decrypts PGP email: new features, improvements and fixed bugs, version by version.';
  return `<!doctype html>
<!-- Generated from CHANGELOG.md in ${REPO}. Edits made here are overwritten. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="canonical" href="${SITE}/gpg-for-gmail/changelog">
<meta name="description" content="${description}">
<link rel="icon" type="image/png" sizes="32x32" href="${SITE}/img/favicon-gpg-32.png">
<link rel="apple-touch-icon" href="${SITE}/img/apple-touch-gpg.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="JFMedia App Studio">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${SITE}/gpg-for-gmail/changelog">
<meta property="og:locale" content="en_US">
<meta property="og:image" content="${SITE}/img/og-gpg.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="GPG for Gmail, a browser extension that decrypts PGP email">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${SITE}/img/og-gpg.png">
<meta name="twitter:image:alt" content="GPG for Gmail, a browser extension that decrypts PGP email">
<meta name="theme-color" content="#0c0b11">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap">
<style>
  :root { --cyan: #19d9ff; --stage: #0E0F12; --text: #F2F1EE; --sub: #A8A9B0; --muted: #8F9099; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--stage); color: var(--text); font: 17px/1.6 Lato, system-ui, sans-serif; }
  a { color: inherit; }
  .wrap { max-width: 880px; margin: 0 auto; padding: 0 32px; }
  .nav .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 84px; max-width: 1120px; }
  .brand { display: flex; align-items: center; gap: 12px; text-decoration: none; font: 900 20px/1 Lato, system-ui, sans-serif; letter-spacing: -.02em; }
  .brand img { width: 40px; height: 40px; border-radius: 10px; display: block; }
  .nav a.back { text-decoration: none; color: var(--sub); font-weight: 700; font-size: 15px; text-align: right; }
  .nav a.back:hover { color: #fff; }
  header.top { padding: 56px 0 40px; background: radial-gradient(760px 360px at 50% -40px, rgba(138,123,255,.28), transparent 70%); text-align: center; }
  .eyebrow { display: inline-block; font-size: 13px; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: var(--cyan); margin-bottom: 18px; }
  h1 { margin: 0; font-weight: 900; letter-spacing: -.04em; line-height: 1.02; font-size: 72px; }
  .lede { margin: 20px auto 0; max-width: 560px; font-size: 19px; color: #C9CBD3; }
  ol { list-style: none; margin: 24px 0 72px; padding: 0; }
  li.entry { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 32px; padding: 28px 0; border-top: 1px solid #262930; }
  li.entry:first-child { border-top: 0; }
  .meta .ver { margin: 0; font-weight: 900; font-size: 18px; line-height: 1.6; letter-spacing: -.01em; }
  .meta .date { font-size: 14px; color: var(--muted); margin-top: 2px; }
  .meta .date a:hover { color: #fff; }
  .meta .latest { display: inline-block; margin-top: 8px; font-size: 11px; font-weight: 900; letter-spacing: .1em; text-transform: uppercase; color: var(--cyan);
    background: rgba(25,217,255,.14); padding: 3px 9px; border-radius: 999px; }
  .items { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; align-content: start; }
  .items li { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 14px; align-items: baseline; color: #D4D5DB; font-size: 18px; }
  .items a { color: #6FE3FF; }
  .items a:hover { color: #B8F1FF; }
  .none { margin: 0; color: var(--sub); }
  .txt { overflow-wrap: anywhere; }
  .tag { justify-self: start; font-size: 11px; font-weight: 900; letter-spacing: .1em; text-transform: uppercase; padding: 3px 10px; border-radius: 999px; }
  .tag.new { color: var(--cyan); background: rgba(25,217,255,.14); }
  .tag.improved { color: #C9C2FF; background: rgba(138,123,255,.18); }
  .tag.fixed { color: #9FD8B0; background: rgba(60,180,100,.16); }
  code { font: 400 .92em ui-monospace, SFMono-Regular, Menlo, monospace; background: #1B1E25; border-radius: 6px; padding: 2px 6px; }
  .foot { margin: 0 0 56px; font-size: 14px; color: var(--muted); }
  footer { max-width: 1160px; margin: 0 auto; padding: 28px 32px 48px; border-top: 1px solid #262930; display: flex; flex-wrap: wrap; gap: 16px; justify-content: space-between; font: 400 14px/1.5 Lato, system-ui, sans-serif; color: var(--sub); }
  footer div { display: flex; flex-wrap: wrap; gap: 20px; }
  @media (max-width: 700px) { h1 { font-size: 48px; } li.entry { grid-template-columns: 1fr; gap: 8px; } .items li { grid-template-columns: 1fr; gap: 4px; } .items { margin-top: 8px; } }
  .skip { position: absolute; left: -9999px; top: 8px; z-index: 100; background: #fff; color: #000; padding: 10px 16px; border-radius: 8px; font-weight: 700; text-decoration: none; }
  .skip:focus { left: 12px; }
</style>
<script src="https://analytics.ahrefs.com/analytics.js" data-key="YI5WWChBziEVMXxw/VDbDQ" async></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<nav class="nav" aria-label="Main"><div class="wrap">
  <a class="brand" href="./"><img src="img/icon.png" alt="">GPG for Gmail</a>
  <a class="back" href="./#roadmap">Back to Roadmap</a>
</div></nav>
<header class="top"><div class="wrap">
  <span class="eyebrow">Changelog</span>
  <h1>What’s new.</h1>
  <p class="lede">Every version of GPG for Gmail, newest first, with what’s new, what’s better and what we’ve fixed.</p>
</div></header>
<main class="wrap" id="main">
<ol>
${entries.join('\n')}
</ol>
<p class="foot">GPG for Gmail is an independent project and isn’t affiliated with or endorsed by Google. Gmail is a trademark of Google LLC.</p>
</main>
<footer>
<span>© 2026 <a href="https://jaxonfox.media">JFMedia</a></span>
<div>
<a href="${SITE}/privacy/">Privacy Policy</a>
<a href="${SITE}/terms/">Terms of Service</a>
<a href="${SITE}/contact/">Contact</a>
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
