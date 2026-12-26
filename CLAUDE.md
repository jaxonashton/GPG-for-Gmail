# Commit messages

When a commit changes something users will notice, add one line per change to the end of its message, in plain language. These lines feed the public changelog:

    Changelog-New: Dark mode for the settings page.
    Changelog-Improved: ...
    Changelog-Fixed: ...

Leave them out for README, test, build and other internal changes. Don't add new entries to CHANGELOG.md by hand, since the workflow does it after the push. Run `git pull --rebase` before pushing.

# Unfinished features

Encrypting, signing, file encryption, PGP/MIME reading, public keys and signature checks aren't released. They run only when `globalThis.__PREVIEW__` is true, in builds made with `GPGMAIL_PREVIEW=1`. PGP/MIME reading has its own switch, `globalThis.__MIME__` (`GPGMAIL_MIME=1`), so it can launch before the rest; previews turn it on too. Until the user says to launch them, keep them off in normal builds and out of the README and changelog. The README text for them is in commit 90fa7bd.

# Releases

Before any release, run `npm run qa` and then the hand checks in QA.md. Don't publish until both pass, and don't report a hand check as done unless someone did it.
