# Changelog

What each build of GPG for Gmail added, improved and fixed. Newest first.

This file and the [changelog page](https://jaxonashton.github.io/apps/gpg-for-gmail/changelog) update themselves. See [Development](README.md#changelog) for how.

<!-- changelog:through f3809f3c876e3ad09fe0b8cf0efd3fa051bfbf12 -->

## Unreleased

## 2.1.0 - 2026-12-26

### New

- The Safari version can be downloaded as a disk image that opens an install window.
- The Chrome version can also be downloaded as a disk image, to install without the Chrome Web Store.
- Decrypt messages in iCloud Mail on the web.
- Choose which email services to use, on the settings page.
- The Firefox version is available from Firefox Add-ons.

### Improved

- The Safari version is now built for Apple silicon Macs only. Intel Macs are no longer supported.
- In Safari, the welcome and settings pages explain how to allow your email sites, so the Decrypt button appears.

## 2.0.1 - 2026-12-17

### New

- A welcome page opens the first time the extension is installed.
- A version for Chrome and other Chromium browsers, in the [Chrome Web Store](https://chromewebstore.google.com/detail/gpg-for-gmail/bjifnfneiohpgcjndhiomgjehfpllfhn) since December 23, 2026.
- A public beta for Firefox 140 and later, in review at Firefox Add-ons.
- The Safari version checks GitHub once a day for a newer release and shows a banner on its settings and welcome pages. It sends nothing about you.

### Improved

- New icon, matching the project site.
- The Chrome and Firefox versions use the name GPG for Gmail on their pages and messages, matching the website.

## 2.0.0 - 2026-12-14

### New

- First release for Safari 27 and later, rebuilt as a Safari Web Extension inside a small Mac app.
- Download that runs on both Apple silicon and Intel Macs.
- Decrypts every PGP message in an open email and leaves the rest of the email as it is.
- Saving your passphrase is now optional.

### Improved

- Decryption uses openpgp.js v6 instead of v1.
- Messages are found by their PGP markers, so Gmail redesigns shouldn't break it.

### Fixed

- Works in Safari again. The 2015 version stopped loading in Safari 12.
- Your private key is no longer printed to the browser console.
- Decrypted text can no longer inject HTML into Gmail.
