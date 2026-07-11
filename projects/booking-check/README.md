# Booking Check

Check a set of bookings for shared resources with Node.js 24 or later.

```sh
node projects/booking-check/check.mjs projects/booking-check/example.json
node --test projects/booking-check/check.test.mjs
```

Each booking needs a unique string ID and start and end times in minute precision with either `Z` or an explicit offset such as `+01:00`. Window bounds accept the same formats, and report timestamps use UTC. The end must follow the start. A booking starting at exactly the previous booking’s end is allowed. The sample returns one conflict, between workshop and repair. Invalid input exits with status 1. Add an optional `resource` string to a booking to check conflicts only against bookings with the same case-sensitive name. Bookings without a resource are checked against one another.

Pass `--from START --until END` together to report availability within a UTC window. Overlapping or adjacent bookings block one continuous span. For the sample, a window of `2026-06-19T09:00Z` through `2026-06-19T12:00Z` returns one open interval from 10:15 to 11:00 UTC.

Use `--resource NAME` to find open time for one named resource. Without a resource filter, availability is time when all resources are open. Use `--min-minutes N` to keep only openings long enough for a booking.

Use `--slot-minutes N` with a window to return the earliest slot of exactly N minutes, or `null` when no slot fits. Choose either `--slot-minutes` or `--min-minutes`. When finding a new time for a reservation, add `--ignore-booking ID` to exclude its current slot and any turnaround buffer it would have applied. Add `--step-minutes N` to align starts to a UTC grid anchored at midnight. N must divide 1440, so grids such as 15 or 30 minutes repeat each day. Add `--limit-slots N` to return up to N chronological alternatives as a `slots` array, with an empty array if none fit. Alternatives may overlap because each is an independent choice. Add `--non-overlapping` to get a set that can be booked together. With a buffer, each suggested booking must have room for its turnaround time inside the window.

Add `--buffer-minutes N` to availability or slot searches to reserve N minutes after each existing booking, including bookings that end just before the window.

Use `--resource NAME` in conflict mode to limit the report to that resource. Add `--details` to include the start, end, and duration of each overlap and its resource name.

Add `--utilization` to a window to report its total, open, and occupied minutes. Overlapping bookings count once. Resource and buffer options apply. Duration filters are unavailable in this mode. Combine `--utilization` with `--by-resource` to report each resource present in the input separately, including a `null` resource for unnamed bookings.

Pass `-` in place of the filename to read a JSON booking array from standard input. Add `--jsonl` to read one booking object per nonblank line from a file or standard input.

Use `--booking ID` to show only conflicts involving one booking. An unknown ID is an input error. Use `--candidate FILE` to check a proposed reservation against the schedule. The candidate file contains one booking object with an ID that is unique across the schedule. Add `--reschedule` when the candidate describes a new time or resource for an existing ID. The preview substitutes it in memory and checks the resulting reservation against the rest of the schedule.

In conflict mode, use `--fail-on-conflict` to keep the JSON report and exit with status 2 when conflicts appear. Invalid input still exits with status 1.

Run `node projects/booking-check/check.mjs --help` for the available modes and options.

Use `--busy` with a window to list the merged intervals blocked by bookings. Resource and buffer options apply. Choose this mode separately from utilization or duration filtering.

Use `--normalize` to export a validated JSON booking array, sorted by start time with timestamps converted to UTC. The output can be used as input for another Booking Check command. Add `--resource NAME` to export only that resource.

Use `--compare-resources` with `--slot-minutes` to return the earliest valid slot for each named resource in the input. A resource with no suitable slot returns `null`. Grid and turnaround options apply.

Add `--latest` to a slot search to start at the end of the window. With `--limit-slots`, results are listed latest first.

The interval model takes inspiration from [PostgreSQL range types](https://www.postgresql.org/docs/current/rangetypes.html). The CLI and implementation are original.
