# Expense Summary

Use Node.js 24 or newer. No package install is required. Run from the repository root.

```sh
node projects/expense-summary/summary.mjs projects/expense-summary/example.json
node --test projects/expense-summary/summary.test.mjs
```

Run `node projects/expense-summary/summary.mjs --help` to list options without opening an input file.

The sample produces a total of `5.25`, with `3.25` for Food and `2.00` for Transit. Supply a UTF-8 JSON array of records with a `category` string and an `amount` string with exactly two decimal places. Use a single currency per report. If any record has a three-letter uppercase `currency` code, every record must have the same code. The report then includes that code. Negative amounts represent refunds. Use `--breakdown` to report positive charges and refund magnitudes separately after applying all filters. Output amounts are strings to preserve precision. Use `--counts` to report matching transaction counts for charges, refunds, and zero amounts. Use `--average` for the net amount per matching transaction, rounded to cents with ties away from zero. With no matching transactions the average is `null` in JSON and blank in CSV. Use `--median` for the middle matching transaction amount. For an even number of transactions it averages the two middle amounts using the same rounding rule as `--average`. Use `--range` to report the smallest and largest matching transaction amounts, with `null` in JSON or blank amounts in CSV when no transactions match.

Pass `-` instead of a filename to read standard input. Use `--input-format jsonl` for one expense per nonblank line. Use `--input-format csv` for comma-separated files with a header containing `category` and `amount`. Optional `date` and `currency` columns use the same rules as JSON. Empty cells in either column are treated as missing fields. CSV supports quoted commas, quotes, and multiline fields. The default format is a JSON array. Supply multiple files to aggregate them in order. Use `--input-format auto` to detect each file from its `.json`, `.jsonl`, `.ndjson`, or `.csv` extension. With auto detection, standard input defaults to JSON. Use `--stdin-format json|jsonl|csv` with a `-` input to override the format for standard input independently of the files. Standard input may be included once.

Add a `date` in `YYYY-MM-DD` format to each record before using `--since DATE` or `--until DATE`. Both boundaries are inclusive. The date filters require every record to have a valid date. Use `--monthly` on dated records to include a chronological list of monthly totals after applying all filters. Add `--weekly` for Monday–Sunday totals labeled with the Monday date. Date filters still apply even when they cut through a week. Use `--yearly` to group the same filtered records by their calendar year. Use `--daily` for totals by transaction date and `--quarterly` for calendar quarters labeled like `2026-Q2`. You can combine period views in one report.

Use `--category NAME` to include only an exact category name. Repeat the option to include several categories. Matching is case-sensitive and ignores leading and trailing spaces.

Repeat `--exclude-category NAME` to omit categories even when they appear in a `--category` filter. Exclusions apply to totals and budgets. Use `--min-amount` and `--max-amount` to restrict individual transactions to an inclusive signed amount range. For example, `--max-amount=-0.01` reports only refunds.

Use `--budget AMOUNT` to compare the filtered total against a nonnegative amount with two decimal places. The report includes the limit, remaining balance, and whether expenses exceeded the limit. Repeat `--category-budget NAME=AMOUNT` to report an exact balance for each named category. Category budgets use all matching expenses before the display limit and report zero spending for absent categories.

Use `--output-format jsonl` to write the entire report as one compact JSON record on a single line. Multiple invocations can append records to the same file.

Use `--output-format csv` to emit the report as rows with section, label, amount, currency, and exceeded columns. Category labels that may be interpreted as formulas are prefixed with an apostrophe. Import the amount column as text if your spreadsheet must preserve precision for very large values.

Use `--category-counts` to include the number of matching transactions for each displayed category. Use `--category-average` to include the average net amount per transaction, rounded using the same rule as `--average`. Use `--category-breakdown` to show gross charges and refund magnitudes alongside each category’s net total. Use `--category-range` to include the smallest and largest matching transaction amounts within each displayed category. Use `--category-median` to show the middle matching amount within each category.

Use `--sort-categories total` to rank categories by exact net spending, largest first. Use `--sort-categories count` to rank by transaction frequency. Equal totals or counts stay in name order. Use `--sort-categories average` to rank by exact average transaction amount before rounding, or `--sort-categories charges` to rank by gross charges before refunds. Use `--top N` to keep the N highest-ranked categories, ranked by spending by default. The report separately accounts for omitted categories, including their transaction count with `--category-counts` or gross charges and refunds with `--category-breakdown`. The grand total and budget still use every matching expense.

Invalid records identify the source file and one-based record number within that file (or the starting line number for CSV or JSON Lines), followed by the record number across all inputs. Malformed files and invalid records exit with status 1 and produce no report.

Inspired by [Ledger](https://github.com/ledger/ledger)'s reporting from local text files. The report, input format, implementation and tests are original.
