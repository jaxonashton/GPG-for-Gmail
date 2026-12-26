# Firefox Add-ons listing

Copy each block into the matching field on addons.mozilla.org. Field names may differ slightly from the ones here.

## Files to upload

| What | File | Made by |
|---|---|---|
| Add-on | `build/GPG-for-Gmail-firefox-2.1.0.zip` | `npm run firefox` |
| Source code | `build/GPG-for-Gmail-firefox-source.zip` | `npm run firefox:source` |

- **Where to distribute:** On this site
- **Compatibility:** Firefox (desktop) only. Leave Firefox for Android unticked.
- **Do you need to submit source code?** Yes, because the add-on is bundled with esbuild.

## Listing

**Name:** GPG for Gmail™ (filled in from the package)

**Summary**

```text
Decrypt PGP-encrypted messages in Gmail™ and iCloud Mail with one click. Your private key stays on your computer.
```

**Description**

```text
Read PGP-encrypted email in Gmail™ and iCloud Mail.

Open a message, click Decrypt, and the encrypted text on the page is replaced with the readable version. Decryption happens on your computer.

HOW IT WORKS
1. Paste your armored private key into the add-on's settings.
2. To use iCloud Mail, tick it in the settings and allow access.
3. Open an encrypted email.
4. Click the Decrypt button in the bottom-right corner and enter your passphrase if asked.

PRIVATE BY DESIGN
• Your key, passphrase and messages are never sent to us or anyone else.
• No account, ads, analytics or tracking.
• It runs only on Gmail, and on iCloud Mail if you turn it on.
• Your passphrase isn't saved unless you choose to save it.
• After you unlock your key, it stays in memory until an hour passes without use or you quit the browser.
• Open source, so you can check how it works.

GOOD TO KNOW
• You need your own PGP private key.
• It decrypts messages that appear as text in the email, starting with "-----BEGIN PGP MESSAGE-----". It doesn't open encrypted attachments.
• It only decrypts. It doesn't encrypt or sign email.
• Your private key is saved in your browser's extension storage. Protect it with a strong passphrase, and only use the add-on on a computer you trust.

Gmail is a trademark of Google LLC. iCloud is a trademark of Apple Inc. This add-on is not affiliated with or endorsed by Google or Apple.
```

| Field | Value |
|---|---|
| Experimental | No |
| Requires payment | No |
| Category | Privacy & Security |
| Support website | https://github.com/jaxonashton/GPG-for-Gmail/issues |
| Homepage | https://jaxonashton.github.io/apps/gpg-for-gmail/ |
| License | GNU Lesser General Public License v3.0. The project is "v3.0 or later", so pick that if it's offered. |
| Privacy policy | Paste the "GPG for Gmail" section of https://jaxonashton.github.io/apps/privacy/ and add the link. |

A support email is optional and would be public.

**Images:** `icon-128.png`, then `screenshot-1-encrypted.png`, `screenshot-2-decrypted.png`, `screenshot-3-passphrase.png` and `screenshot-4-settings.png`.

## Notes for reviewers

```text
The add-on finds PGP message blocks on mail.google.com, and on iCloud Mail if the user turns it on, and decrypts them on the user's computer. It makes no network requests. The one fetch() call, in content.js, belongs to the switched-off attachment feature described below and is never reached in this package.

BUILD: see BUILD-FIREFOX.md in the source package (npm ci, then npm run firefox). The bundled libraries are openpgp 6.3.3 and postal-mime 4.2.1, unmodified from npm.

UNFINISHED CODE: the source includes encryption, signing and attachment features that are not released. A build flag keeps them off in this package.

TO TEST
Test files: https://github.com/jaxonashton/GPG-for-Gmail/tree/master/store
1. Click the add-on's toolbar button. Paste all of reviewer-test-key.asc into "Armored private key" and save.
2. Email the contents of reviewer-test-message.txt to a Gmail account as plain text.
3. Open that email in Gmail and click Decrypt (bottom right).
4. Enter the passphrase: store-review-only
The encrypted block becomes a short message about a venue. The key is a throwaway made for this test.
```
