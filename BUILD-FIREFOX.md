# Building the Firefox package

These steps recreate the Firefox add-on, GPG for Gmail™, from this source code.

## What you need

- macOS or Linux
- [Node.js](https://nodejs.org/en/download) 24 or later, which includes npm
- The `zip` command. macOS includes it. On Ubuntu: `sudo apt-get install zip`

## Steps

Run these in the folder that contains this file:

```bash
npm ci
npm run firefox
```

`npm ci` installs the exact versions in `package-lock.json` from the npm registry.

The result is in `build/firefox/`. The same files are zipped as `build/GPG-for-Gmail-firefox-<version>.zip`. Compare the files, not the zip itself, because a zip also stores file times.

## What the build does

`scripts/build.mjs` uses [esbuild](https://esbuild.github.io) to bundle the files in `src/` with two libraries:

- [openpgp](https://www.npmjs.com/package/openpgp), which decrypts the messages
- [postal-mime](https://www.npmjs.com/package/postal-mime)

It then copies the pages and icons from `extension/` and adjusts the manifest and page text for Firefox. Names and spacing are not minified. esbuild's `minifySyntax` option is on so that switched-off code is left out where possible.

## Unfinished features

The source also contains code for encrypting, signing, files, PGP/MIME, public keys and signature checks. These features aren't released. They run only in test builds made with `GPGMAIL_PREVIEW=1`, and the published add-on only decrypts.
