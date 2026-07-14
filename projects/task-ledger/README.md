# Task Ledger

Use Node.js 24 or newer with its bundled SQLite module. No package install is required. Run from the repository root and choose a database path in an existing writable directory.

```sh
node projects/task-ledger/tasks.mjs tasks.sqlite add "Write tests"
node projects/task-ledger/tasks.mjs tasks.sqlite list
node projects/task-ledger/tasks.mjs tasks.sqlite done 1
node --test projects/task-ledger/tasks.test.mjs
```

Use `add-many TITLE...` to insert one task per argument in a single transaction. Quote titles containing spaces. The command prints their IDs as a JSON array. Use `add-due-many YYYY-MM-DD TITLE...` to assign the same due date to every new task. Use `add-due YYYY-MM-DD TEXT` to create a scheduled task in one transaction.

On a fresh database, the first command prints ID `1`. The list prints one JSON object per task in ID order. Use `list-json [open|done]` to print a single JSON array, including `[]` if nothing matches. Use `duplicate ID` to copy a task’s title into a new pending task with no due date. Use `show ID` to retrieve one task, including its due date if scheduled. Use `find TEXT` to search pending and completed task titles for a case-insensitive, literal fragment. Use `find-open TEXT` to search pending tasks or `find-done TEXT` to search completed tasks. Use `list open` for pending tasks or `list done` for completed tasks. Use `reopen 1` to make a completed task pending again. Both `done` and `reopen` print the affected ID and are safe to repeat. Use `done-many ID...` or `reopen-many ID...` to change several tasks together. A missing or invalid ID prevents all changes. The commands return a JSON array of unique affected IDs. Use `rename 1 "Review the draft"` to change a title while retaining its completion status. Run `stats` to report the `total`, `open`, and `done` counts as one JSON object. Invalid commands and missing IDs exit with status 1. Keep the database file to retain your tasks.

Use `scheduled [open|done]` to list dated tasks in due-date order, optionally filtering by completion. Use `unscheduled` to list pending tasks that have no due date. Add `done` for completed tasks or `all` for both statuses. Use `due-calendar START END` to report pending and completed counts per due date in an inclusive range. Dates with no assigned tasks are omitted. Run `due-stats YYYY-MM-DD` to count overdue, same-day, upcoming, and unscheduled pending tasks relative to the supplied date. Use `schedule ID YYYY-MM-DD` to assign or replace a due date. Use `schedule-many YYYY-MM-DD ID...` to set the same due date on several tasks atomically. A missing task cancels the entire update. The list includes a `due` field for scheduled tasks. Use `due-on YYYY-MM-DD` to list pending tasks due on exactly one day. Use `next` to print the earliest scheduled pending task, breaking ties by task ID. If no pending task has a due date, it prints nothing. Use `upcoming YYYY-MM-DD` to list pending tasks due after the given day. Use `overdue YYYY-MM-DD` to list pending tasks due strictly before the given day. Use `agenda YYYY-MM-DD` to list pending tasks due on or before that date, earliest first. Use `agenda-between START END` to include only pending tasks due within an inclusive date range. Use `agenda-json START END` for the same range as a single JSON array. Use `unschedule ID` to clear a due date while retaining the task. Use `unschedule-many ID...` to clear several due dates in one transaction. Both commands can be repeated, and a missing task causes the whole update to fail. Use `move-date OLD NEW` to move all pending tasks due on one date to another. The result lists affected task IDs. Use `defer ID DAYS` to move an existing due date forward by 1 to 3,660 calendar days. It prints the new date. Use `defer-many DAYS ID...` to move several deadlines atomically and return each task’s new due date.

Use `export` to print a versioned JSON snapshot of every task, including completion and due dates. Redirect standard output to save the snapshot. Use `restore SNAPSHOT.json` with a new or empty ledger to import it, preserving IDs, completion, and due dates. The entire snapshot is validated before importing. Existing tasks are protected by refusing to restore into a nonempty ledger.

Run `check` on an existing ledger to check SQLite integrity, foreign keys, and stored due dates without modifying it. A reported problem exits with status 1.

Use `backup FILE` to write a consistent SQLite copy of an existing ledger. The destination must be new, and its directory must support hard links. The command refuses to overwrite an existing file.

Inspired by [todo.txt-cli](https://github.com/todotxt/todo.txt-cli). The SQLite format, code and tests are original.
