# File Checksum

Use Node.js 24 or newer. No package install is required. Run from the repository root.

```sh
node projects/file-checksum/checksum.mjs hash README.md
node projects/file-checksum/checksum.mjs verify README.md YOUR_64_CHARACTER_DIGEST
node --test projects/file-checksum/checksum.test.mjs
```

The `hash` command streams the file and prints its lowercase SHA-256 digest. Replace the example digest with a previously recorded or trusted digest when running `verify`. Verification accepts either letter case and prints a confirmation on match.

Exit status indicates success (0), mismatch (1), or invalid arguments or an unreadable file (2).

Inspired by [RHash](https://github.com/rhash/RHash)'s checksum calculation and verification. The CLI and tests are original.
