# File Checksum

Use Node.js 24 or newer. No package install is required. Run from the repository root.

```sh
node projects/file-checksum/checksum.mjs hash README.md
node projects/file-checksum/checksum.mjs verify README.md YOUR_64_CHARACTER_DIGEST
node --test projects/file-checksum/checksum.test.mjs
```

Pass `-` as the input path to `hash` or `verify` to read standard input. The `hash` command streams the file and prints its lowercase SHA-256 digest. Replace the example digest with a previously recorded or trusted digest when running `verify`. Verification accepts either letter case and prints a confirmation on match. Append `--algorithm=sha512` to `hash` or `verify` to use SHA-512. The expected digest then needs 128 hexadecimal characters.

Exit status indicates success (0), mismatch (1), or invalid arguments or an unreadable file (2).

Run `node projects/file-checksum/checksum.mjs manifest ROOT FILE...` to print a versioned SHA-256 manifest as JSON. Supply file paths relative to `ROOT` using forward slashes. The manifest lists unique paths in sorted order. Append `--algorithm=sha512` to `manifest` or `snapshot` to produce SHA-512 entries. Verification and export read the algorithm from the manifest. When importing or verifying a plain SHA-512 checksum list, pass `--algorithm=sha512`. Manifest comparisons require matching algorithms. Redirect the output to save it for later use.

Use `node projects/file-checksum/checksum.mjs snapshot ROOT` to include every regular file below a directory, including hidden files. A snapshot skips symbolic links and other special files. Append `--exclude=PATH` to omit an exact root-relative file or an entire directory subtree. Repeat the option for multiple exclusions. The snapshot records the exclusion paths. Save the output outside the directory being scanned.

Run `node projects/file-checksum/checksum.mjs verify-manifest ROOT MANIFEST.json` to check each listed file. The JSON report identifies matching, changed, and unreadable files. Append `--summary` to any manifest or checksum-list verification command to count matches, mismatches, missing files, unreadable files, and unexpected paths. Use `--changes-only` to omit matching files from the detailed report while keeping complete summary counts and the same exit status. Use `--fail-fast` to stop hashing at the first failed listed file and include an `unchecked` count. Tree verification still scans for unexpected paths. Use `verify-tree ROOT MANIFEST.json` to also flag unexpected regular files. The check respects the exclusions recorded in the snapshot and exits with status 1 if it finds unexpected files. Exit status is 1 if any file changed or couldn't be read, and 2 if the manifest is invalid or the root cannot be resolved.

Run `node projects/file-checksum/checksum.mjs compare BEFORE.json AFTER.json` to compare two saved manifests without accessing the underlying files. The report lists added, removed, and changed paths. Append `--moves` to flag possible renames when exactly one removed path and one added path have matching digests. The original path lists still appear. Exit status is 0 for equal manifests, 1 for differences, and 2 for invalid or unreadable input.

Use `export-list MANIFEST.json` to write a SHA-256 check list suitable for other checksum tools. Paths remain relative to the original manifest root. Use `import-list CHECKSUMS` to convert a standard text- or binary-mode SHA-256 list back to JSON for verification. Paths must meet the manifest's relative-path rules. Use `verify-list ROOT CHECKSUMS` to check a standard list directly and get the same per-file report as `verify-manifest`.

Use `duplicates MANIFEST.json` to list groups of two or more paths with the same SHA-256. It analyzes saved checksums without reopening the files. Use `manifest-stats MANIFEST.json` for counts of files, unique digests, extra copies, and paths per extension.

Inspired by [RHash](https://github.com/rhash/RHash)'s checksum calculation and verification. The CLI and tests are original.
