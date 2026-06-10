# JSON Lines Inspector

Use Node.js 24 or newer. No package install is required. Run from the repository root.

```sh
node projects/jsonl-inspector/inspect.mjs projects/jsonl-inspector/example.jsonl
node --test projects/jsonl-inspector/inspect.test.mjs
```

The sample reports three records. Each top-level field shows how many records contain it, how many omit it, and how often each JSON type occurs. For example, `mm` is present twice, missing once, and has one number and one null. Input is streamed from a UTF-8 file. Pass `-` as the file argument to inspect data piped to standard input. Blank lines are skipped by default. Use `--strict-lines` to reject empty or whitespace-only lines. A single final line terminator is allowed. Invalid JSON or a non-object record reports its line number and exits with status 1.

Use `--require FIELD` to reject records that omit a field. You can repeat the option. An explicitly present `null` counts as present. Use `--field FIELD` one or more times to limit the report. A selected field missing from every record still appears with a zero present count.

Use `--type FIELD=TYPE` to check present values against a JSON type (`array`, `boolean`, `null`, `number`, `object`, or `string`). The option can be repeated. Combine it with `--require` when the field must also be present. Validation checks all records even if the report selects different fields.

Use `--contract RULES.json` to reuse rules across pipelines. For example, `{"version":1,"required":["city"],"types":{"city":"string"}}` requires each record to have a string `city`. Set `"closed":true` to reject fields outside fields declared by the contract or CLI rules. Add `"enums":{"state":["ready","paused"]}` to restrict present field values to an explicit set of JSON scalars. A number and its string representation count as different values. CLI rules may add constraints. Conflicting type rules are rejected before reading records.

Use `--collect-errors` to scan the full input, report up to 100 rejected lines, and summarize valid records only. The report counts all rejected records and flags truncated diagnostics. The command exits with status 1 if it rejects any record. Pair `--collect-errors` with `--max-errors N` to stop after N rejected records. A report with `limitReached: true` covers only the lines scanned up to that limit.

Use `"ranges":{"score":{"min":0,"max":100}}` to require finite numbers within inclusive bounds whenever the field is present. Either bound may be omitted. Combine a range with `required` if the field must always appear.

Use `--numeric-stats` to add the count, minimum, and maximum of finite numbers for each reported field with numeric values. Numbers beyond JavaScript's finite range are counted separately. Rejected rows and non-numeric values are excluded from the extrema.

Use `"lengths":{"name":{"min":1,"max":80}}` to bound the number of Unicode code points in a present string. Either bound may be omitted.

Use `"arraySizes":{"tags":{"max":5}}` to constrain how many items a present array can contain. Add `min` when empty arrays should be rejected.

Use `"integers":["id"]` when present values must be whole numbers within JavaScript's safe integer range. Numeric strings and fractions are rejected.

Use `"prefixes":{"code":"INV-"}` to require a literal, case-sensitive prefix on a present string.

Use `"requiredPaths":["/meta/items/0/id"]` for nested fields or array entries. Paths use [JSON Pointer](https://datatracker.ietf.org/doc/html/rfc6901) escaping (`~1` for slash and `~0` for tilde). Explicit `null` counts as present, and top-level rules retain literal field names. Set `"pathTypes":{"/meta/items/0/id":"number"}` to validate the type of a present nested value. Combine it with `requiredPaths` when the nested value is mandatory. In closed mode, a nested rule declares its top-level field.

Inspired by the field summaries in [xsv](https://github.com/BurntSushi/xsv). The implementation, sample and tests are original.
