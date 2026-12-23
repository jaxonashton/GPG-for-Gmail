// Bundles src/ for Safari (into extension/dist/) or Chromium browsers.
//
//   node scripts/build.mjs             Safari
//   node scripts/build.mjs --watch     Safari, rebuilding on every change
//   node scripts/build.mjs --chromium  Chrome, Edge, Brave...: build/chromium/ and a zip
//
// Set GPGMAIL_PREVIEW=1 to turn on unfinished features, for testing only.
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const chromium = process.argv.includes('--chromium');
const preview = process.env.GPGMAIL_PREVIEW === '1';
const CHROMIUM_DIR = preview ? 'build/chromium-preview' : 'build/chromium';

const options = {
  entryPoints: {
    background: 'src/background.js',
    content: 'src/content.js',
    options: 'src/options.js',
    banner: 'src/banner.js',
  },
  outdir: chromium ? `${CHROMIUM_DIR}/dist` : 'extension/dist',
  bundle: true,
  format: 'iife',
  target: [chromium ? 'chrome120' : 'safari16'],
  // Read these directly where they're used, not through a shared constant, or
  // esbuild can't leave the switched-off code out of the Chromium package.
  // __PREVIEW__ covers encrypting, signing, files, PGP/MIME, public keys and
  // signature checks.
  define: { 'globalThis.__CHROMIUM__': String(chromium), 'globalThis.__PREVIEW__': String(preview) },
  minify: false,
  minifySyntax: chromium, // drops switched-off code from the store package
  legalComments: 'linked',
  logLevel: 'info',
};

if (chromium) {
  await buildChromium();
} else if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}

async function buildChromium() {
  rmSync(CHROMIUM_DIR, { recursive: true, force: true });
  cpSync('extension', CHROMIUM_DIR, { recursive: true, filter: (path) => path !== 'extension/dist' });

  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  manifest.minimum_chrome_version = '120';
  // Google allows "for Gmail" with the trademark sign, but not names built from its marks.
  manifest.name = 'GPG for Gmail\u2122';
  manifest.description = 'Decrypt PGP-encrypted messages in Gmail\u2122. Your private key stays on your computer.';
  delete manifest.host_permissions; // only used by Safari's update check
  manifest.action = { default_title: 'GPG for Gmail settings' }; // toolbar button, opens settings
  if (preview) manifest.name = 'GPG for Gmail\u2122 (test build)';
  writeFileSync(`${CHROMIUM_DIR}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);

  // The pages are written for Safari on a Mac. Swap the parts that differ.
  reword('welcome.html', [[
    'In <strong>Safari → Settings → Extensions</strong>, tick <strong>GPGmail</strong> and allow it on <code>mail.google.com</code>.',
    'If Gmail is already open, reload its tab.',
  ]]);
  reword('options.html', [
    ['keeps it in memory until Safari unloads the extension.',
      'keeps your key unlocked in memory. It asks again after an hour without use, or when you restart the browser.'],
    ['Copy it with: <code>gpg --export-secret-key -a "Your Name" | pbcopy</code>',
      'Print it with <code>gpg --export-secret-key -a "Your Name"</code>, then copy the whole block.'],
    ['Copy one with: <code>gpg --export -a "their@email.com" | pbcopy</code>',
      'Print one with <code>gpg --export -a "their@email.com"</code>, then copy the whole block.'],
  ]);

  await esbuild.build(options);

  if (preview) {
    console.log(`Built ${CHROMIUM_DIR}, a test build with unfinished features. Don't share it.`);
    return;
  }

  const zip = `GPG-for-Gmail-chromium-${manifest.version}.zip`;
  rmSync(`build/${zip}`, { force: true });
  execFileSync('zip', ['-rqX', `../${zip}`, '.', '-x', '*.DS_Store'], { cwd: CHROMIUM_DIR });
  console.log(`Built ${CHROMIUM_DIR} and build/${zip}`);
}

function reword(file, swaps) {
  const path = `${CHROMIUM_DIR}/${file}`;
  let html = readFileSync(path, 'utf8');
  for (const [from, to] of swaps) {
    if (!html.includes(from)) throw new Error(`${file} no longer contains: ${from}`);
    html = html.replace(from, () => to);
  }
  writeFileSync(path, html);
}
