# Dev Project Lab

Original projects were built for this exercise. The exercise commit dates are simulated in the Africa/Casablanca time zone.

| Project | What it does |
| --- | --- |
| [Unit Converter](projects/unit-converter/) | Converts length, mass and time between supported units. |
| [Task Ledger](projects/task-ledger/) | Stores and completes tasks in a local SQLite database. |
| [Expense Summary](projects/expense-summary/) | Totals expenses and refunds by category using exact decimal amounts. |
| [File Checksum](projects/file-checksum/) | Computes and verifies SHA-256 checksums for local files. |
| [JSON Lines Inspector](projects/jsonl-inspector/) | Counts records, field presence and field types in JSON Lines files. |
| [Booking Check](projects/booking-check/) | Finds overlapping reservations and open time for a shared resource. |

Each project README lists its entry point, example output, tests and inspiration. The new tools use Node.js 24 or newer and require no package installation. For the entire suite, run `npm ci` and `npm test` from the repository root.

## Inventory Dashboard

Run npm start and open http://localhost:3000/dashboard/ to browse the inventory served by the item API. Search by name, choose a name sort order, or use Previous and Next to browse more items. Copy the dashboard URL to share the current search, sort order, and page. Use Add item to create a record with a text code or a positive integer ID. Use Add several items to submit a JSON array of up to 100 new items. If any entry is invalid or conflicts, the whole batch is rejected. Use a row’s Rename button to update the name while retaining the ID. Download a complete JSON snapshot from the Backup section on localhost or HTTPS. The dashboard checks the response digest before saving the file. Download CSV provides a separate spreadsheet export with formula-like text escaped. Use the JSON snapshot for restoring inventory. Select a saved JSON snapshot and use Compare to see additions, removals, and renames without changing the live inventory. After a comparison with new IDs and no renames, choose Add missing items to import them. The service preserves existing items and rejects the whole merge if it detects a conflicting ID.

## Booking Check

Open `/bookings/` after starting the app to enter reservations and check overlaps or find open time. Load a saved JSON booking array to populate the form, or enter bookings manually. Use Save bookings as JSON to download your validated bookings, sorted by UTC start time. The page uses the Booking Check API.

## Booking Check API

Send `POST /api/v1/bookings/report` with a `bookings` array of up to 200 entries. Each booking has an `id`, `start`, and `end`, with an optional `resource`. Without a window the API returns conflict pairs and their exact overlap. Supply both `from` and `until` to get open intervals. Use `resource` to select a name in either mode. In window mode, `minMinutes` filters short openings and `bufferMinutes` blocks turnaround time after reservations. Use `slotMinutes` instead of `minMinutes` to get up to five candidate slots of the requested duration, with starts aligned to 15-minute UTC boundaries. Use `utilization: true` with a window to report open and occupied minutes without double-counting overlapping bookings. Add `byResource: true` to break out the totals by resource, without selecting a single resource. Timestamps accept UTC or an explicit offset. The endpoint evaluates the request without storing bookings.

## Unit Converter website

Open `/converter/` after starting the app to convert values between compatible units, including pace and speed or fuel economy and consumption. The page loads unit symbols and conversion rules from the Unit Converter API.

## Unit Converter API

Use `GET /api/v1/conversions/units` to list unit symbols by family and `GET /api/v1/conversions/targets?from=UNIT` to find compatible targets. Send `POST /api/v1/conversions/convert` with a numeric `value` and `from` and `to` symbols. The API uses the same conversion rules as the CLI.

## Legacy Docker API

To run the existing item API locally with Node.js 24 or newer:

```sh
npm ci
npm start
```

To run it in Docker:

```sh
docker build -t dev-project-lab-api .
docker run --rm -p 127.0.0.1:3000:3000 dev-project-lab-api
```

With either launch method, open another terminal to exercise the routes:

```sh
curl http://localhost:3000/
curl -X PUT -H 'Content-Type: application/json' --data '{"id":3,"name":"Third"}' http://localhost:3000/addItems
curl -X DELETE http://localhost:3000/deleteItem/3
```

The first call lists the two seed items on a fresh start. The next calls add and delete item 3. The API reports operation outcomes in the JSON `statuscode` field. Deleting an absent ID reports `404` there. By default the list resets on restart. Set `ITEM_DB` to a writable SQLite file path before starting the server to persist items. A new database starts with the two seed items by default. Set `ITEM_SEED=empty` before starting a fresh inventory for restoration. This setting only affects initialization and leaves existing databases intact. The versioned endpoint `GET /api/v1/items` returns `items`, `total`, `limit`, and `offset`. Use `?limit=10&offset=0` for pagination. The default limit is 25, and the maximum is 100. Add `q=term` for a case-insensitive name search. Pagination and `total` then apply to matching items. Add `sort=name` for ascending case-insensitive name order or `sort=-name` for descending order. Sorting happens before pagination, and ties retain insertion order. Use `GET /api/v1/items/:id` for one item. An unknown ID returns HTTP 404.

Send `POST /api/v1/items` with JSON `id` and `name` to create an item and receive HTTP 201 and a `Location` header. Use a positive safe integer ID or a string of up to 64 letters, digits, underscores, or hyphens that starts with a letter or digit. Names are trimmed and limited to 120 characters. Duplicate IDs return HTTP 409. Use `PATCH /api/v1/items/:id` with a JSON `name` to rename an item, or `DELETE /api/v1/items/:id` to remove it. A successful delete returns HTTP 204 with an empty body. Send an array of 1 to 100 items to `POST /api/v1/items/bulk` to create them together. If any entry is invalid or its ID conflicts, the entire batch is rejected.

Use `GET /api/v1/inventory/export` to download all current items as an `inventory.json` array. Export reads one snapshot and ignores pagination. Its [Content-Digest](https://www.rfc-editor.org/rfc/rfc9530.html) header contains the SHA-256 of the exact UTF-8 response bytes for integrity checks. Post its JSON array to `/api/v1/inventory/preview` to validate it and see whether the destination is empty or already matches the snapshot. Preview leaves the inventory unchanged. Post the same array to `/api/v1/inventory/restore` to restore it into an empty inventory. The empty check and insert run together. Retrying the same snapshot in the same order returns success. A different snapshot sent to a nonempty inventory returns HTTP 409. Both endpoints use the API's default JSON body limit of 100 KB. Versioned routes return JSON errors for malformed bodies (HTTP 400), oversized bodies (HTTP 413), and unsupported body encodings (HTTP 415).

Post a snapshot to `/api/v1/inventory/compare` to see which items it would add, remove, or rename. Comparison leaves the live inventory unchanged, ignores array order, and distinguishes string IDs from numeric IDs. Post a snapshot to `/api/v1/inventory/merge` to add new IDs while keeping all existing items. Identical entries are skipped. Changed names and ID aliases that conflict with live items return HTTP 409 and prevent the entire merge.

Use `GET /api/v1/inventory/readiness` to check whether the configured inventory can be read. It reports HTTP 503 when storage is unavailable.

Run `node --test test/api.test.cjs` to check both API entry points.
