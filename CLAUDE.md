# Commit messages

When a commit changes something users will notice, add one line per change to the end of its message, in plain language. These lines feed the public changelog:

    Changelog-New: Encrypt files to attach to an email.
    Changelog-Improved: ...
    Changelog-Fixed: ...

Leave them out for README, test, build and other internal changes. Don't add new entries to CHANGELOG.md by hand, since the workflow does it after the push. Run `git pull --rebase` before pushing.
