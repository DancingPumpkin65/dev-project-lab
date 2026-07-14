import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./tasks.mjs', import.meta.url))

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'task-ledger-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'tasks.sqlite')
  return { file, run: (...args) => spawnSync(process.execPath, [cli, file, ...args], { encoding: 'utf8' }) }
}

test('lists just the requested due date and excludes completed tasks', t => {
  const { run } = fixture(t)
  for (const title of ['Earlier', 'On day', 'Completed']) assert.equal(run('add', title).status, 0)
  assert.equal(run('schedule', '1', '2026-07-05').status, 0)
  assert.equal(run('schedule-many', '2026-07-06', '2', '3').status, 0)
  assert.equal(run('done', '3').status, 0)
  const result = run('due-on', '2026-07-06')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).id, 2)
  assert.equal(run('due-on', '2026-07-07').stdout, '')
})

test('lists only pending tasks due before the reference date', t => {
  const { run } = fixture(t)
  for (const title of ['Overdue', 'Today', 'Finished']) assert.equal(run('add', title).status, 0)
  assert.equal(run('schedule-many', '2026-07-05', '1', '3').status, 0)
  assert.equal(run('schedule', '2', '2026-07-06').status, 0)
  assert.equal(run('done', '3').status, 0)
  const result = run('overdue', '2026-07-06')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).id, 1)
})

test('lists upcoming pending tasks in due-date order', t => {
  const { run } = fixture(t)
  for (const title of ['Later', 'Today', 'Soon']) assert.equal(run('add', title).status, 0)
  assert.equal(run('schedule', '1', '2026-07-09').status, 0)
  assert.equal(run('schedule', '2', '2026-07-06').status, 0)
  assert.equal(run('schedule', '3', '2026-07-07').status, 0)
  const result = run('upcoming', '2026-07-06')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.trim().split('\n').map(line => JSON.parse(line).id), [3, 1])
})

test('agenda-focus search matches pending titles only', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Fix parser').status, 0)
  assert.equal(run('add', 'Fix display').status, 0)
  assert.equal(run('done', '1').status, 0)
  const result = run('find-open', 'FIX')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).id, 2)
})

test('agenda-focus next chooses the earliest pending date and breaks ties by ID', t => {
  const { run } = fixture(t)
  assert.equal(run('next').stdout, '')
  for (const label of ['Later', 'First', 'Second']) assert.equal(run('add', label).status, 0)
  assert.equal(run('schedule', '1', '2026-07-09').status, 0)
  assert.equal(run('schedule-many', '2026-07-08', '2', '3').status, 0)
  assert.equal(JSON.parse(run('next').stdout).id, 2)
  assert.equal(run('done', '2').status, 0)
  assert.equal(JSON.parse(run('next').stdout).id, 3)
})

test('task creation accepts a due date and rejects an invalid date without inserting', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due', '2026-02-30', 'Invalid').status, 1)
  assert.equal(run('add-due', '2026-07-08', 'Review', 'notes').stdout.trim(), '1')
  assert.deepEqual(JSON.parse(run('show', '1').stdout),
    { id: 1, title: 'Review notes', done: false, due: '2026-07-08' })
})

test('task creation accepts multiple titles and rejects a blank title as a batch', t => {
  const { run } = fixture(t)
  assert.equal(run('add-many', 'One', '  ').status, 1)
  assert.deepEqual(JSON.parse(run('add-many', 'First item', ' Second item ').stdout), [1, 2])
  assert.equal(JSON.parse(run('show', '2').stdout).title, 'Second item')
})

test('task creation assigns the requested due date to every title in a batch', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due-many', '2026-07-09', 'Good', ' ').status, 1)
  assert.deepEqual(JSON.parse(run('add-due-many', '2026-07-09', 'Draft', 'Review').stdout), [1, 2])
  assert.deepEqual(run('due-on', '2026-07-09').stdout.trim().split('\n').map(line => JSON.parse(line).title),
    ['Draft', 'Review'])
})

test('task creation duplicates a title without copying completion or due date', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due', '2026-07-09', 'Review').status, 0)
  assert.equal(run('done', '1').status, 0)
  assert.equal(run('duplicate', '99').status, 1)
  assert.equal(run('duplicate', '1').stdout.trim(), '2')
  assert.deepEqual(JSON.parse(run('show', '2').stdout), { id: 2, title: 'Review', done: false })
})

test('task view searches completed titles separately from pending titles', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Read notes').status, 0)
  assert.equal(run('add', 'Read draft').status, 0)
  assert.equal(run('done', '2').status, 0)
  assert.equal(JSON.parse(run('find-done', 'READ').stdout).id, 2)
  assert.equal(run('find-done', 'notes').stdout, '')
})

test('task view exports a filtered JSON array and a valid empty array', t => {
  const { run } = fixture(t)
  assert.deepEqual(JSON.parse(run('list-json').stdout), [])
  assert.equal(run('add-due', '2026-07-10', 'Scheduled').status, 0)
  assert.equal(run('add', 'Pending').status, 0)
  assert.equal(run('done', '1').status, 0)
  assert.deepEqual(JSON.parse(run('list-json', 'done').stdout),
    [{ id: 1, title: 'Scheduled', done: true, due: '2026-07-10' }])
})

test('task view lists scheduled work by due date and filters completed items', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due', '2026-07-12', 'Later').status, 0)
  assert.equal(run('add-due', '2026-07-11', 'Earlier').status, 0)
  assert.equal(run('add', 'No date').status, 0)
  assert.equal(run('done', '2').status, 0)
  assert.deepEqual(run('scheduled').stdout.trim().split('\n').map(line => JSON.parse(line).id), [2, 1])
  assert.equal(JSON.parse(run('scheduled', 'done').stdout).id, 2)
})

test('task view can include completed undated tasks while preserving the pending default', t => {
  const { run } = fixture(t)
  assert.equal(run('add-many', 'Open', 'Done').status, 0)
  assert.equal(run('add-due', '2026-07-11', 'Scheduled').status, 0)
  assert.equal(run('done', '2').status, 0)
  assert.equal(JSON.parse(run('unscheduled').stdout).id, 1)
  assert.equal(JSON.parse(run('unscheduled', 'done').stdout).id, 2)
  assert.deepEqual(run('unscheduled', 'all').stdout.trim().split('\n').map(line => JSON.parse(line).id), [1, 2])
})

test('rescheduling moves pending tasks on exactly the requested date', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due-many', '2026-07-13', 'One', 'Two', 'Done').status, 0)
  assert.equal(run('done', '3').status, 0)
  assert.deepEqual(JSON.parse(run('move-date', '2026-07-13', '2026-07-15').stdout), [1, 2])
  assert.equal(JSON.parse(run('show', '3').stdout).due, '2026-07-13')
  assert.equal(JSON.parse(run('show', '2').stdout).due, '2026-07-15')
})

test('rescheduling defers a batch once per ID and rolls back on a missing deadline', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due-many', '2026-07-13', 'One', 'Two').status, 0)
  const failed = run('defer-many', '2', '1', '99')
  assert.equal(failed.status, 1)
  assert.equal(JSON.parse(run('show', '1').stdout).due, '2026-07-13')
  assert.deepEqual(JSON.parse(run('defer-many', '2', '2', '1', '2').stdout),
    [{ id: 2, due: '2026-07-15' }, { id: 1, due: '2026-07-15' }])
})

test('agenda report exports an inclusive pending range as one JSON array', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due', '2026-07-14', 'End').status, 0)
  assert.equal(run('add-due', '2026-07-13', 'Start').status, 0)
  assert.equal(run('add-due', '2026-07-15', 'Outside').status, 0)
  assert.deepEqual(JSON.parse(run('agenda-json', '2026-07-13', '2026-07-14').stdout).map(task => task.id), [2, 1])
  assert.deepEqual(JSON.parse(run('agenda-json', '2026-07-16', '2026-07-16').stdout), [])
})

test('agenda report counts pending and completed tasks separately on each due date', t => {
  const { run } = fixture(t)
  assert.equal(run('add-due-many', '2026-07-14', 'Pending', 'Finished').status, 0)
  assert.equal(run('add-due', '2026-07-16', 'Later').status, 0)
  assert.equal(run('done', '2').status, 0)
  assert.deepEqual(JSON.parse(run('due-calendar', '2026-07-14', '2026-07-16').stdout), [
    { due: '2026-07-14', open: 1, done: 1 },
    { due: '2026-07-16', open: 1, done: 0 }
  ])
})

test('persists tasks across runs and completes them idempotently', t => {
  const { run } = fixture(t)
  assert.equal(run('list').stdout, '')
  assert.equal(run('add', "Pick up Alex's book").stdout.trim(), '1')
  assert.equal(run('add', 'Write tests').stdout.trim(), '2')
  assert.equal(run('done', '2').status, 0)
  assert.equal(run('done', '2').status, 0)
  const list = run('list')
  assert.equal(list.status, 0)
  assert.deepEqual(list.stdout.trim().split('\n').map(line => JSON.parse(line)), [
    { id: 1, title: "Pick up Alex's book", done: false },
    { id: 2, title: 'Write tests', done: true }
  ])
})

test('reopens a completed task and reports missing IDs', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Read').status, 0)
  assert.equal(run('done', '1').status, 0)
  assert.equal(run('reopen', '1').status, 0)
  assert.equal(run('reopen', '1').status, 0)
  assert.equal(JSON.parse(run('list').stdout).done, false)
  assert.equal(run('reopen', '2').status, 1)
})

test('filters pending and finished tasks while preserving ID order', t => {
  const { run } = fixture(t)
  for (const title of ['First', 'Second', 'Third']) assert.equal(run('add', title).status, 0)
  assert.equal(run('done', '2').status, 0)
  const list = (...args) => {
    const result = run('list', ...args)
    assert.equal(result.status, 0)
    return result.stdout.trim().split('\n').map(line => JSON.parse(line).id)
  }
  assert.deepEqual(list(), [1, 2, 3])
  assert.deepEqual(list('open'), [1, 3])
  assert.deepEqual(list('done'), [2])
  assert.equal(run('list', 'unknown').status, 1)
})

test('renames only the selected title and rejects invalid updates', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Old title').status, 0)
  assert.equal(run('done', '1').status, 0)
  assert.equal(run('rename', '1', '  ').status, 1)
  assert.equal(run('rename', '01', 'Wrong').status, 1)
  assert.equal(run('rename', '2', 'Missing').status, 1)
  assert.equal(run('rename', '1', "Review Alex's draft").stdout.trim(), '1')
  assert.deepEqual(JSON.parse(run('list').stdout), {
    id: 1, title: "Review Alex's draft", done: true
  })
})

test('reports zero counts for an empty ledger and tracks state transitions', t => {
  const { run } = fixture(t)
  const stats = () => {
    const result = run('stats')
    assert.equal(result.status, 0)
    return JSON.parse(result.stdout)
  }
  assert.deepEqual(stats(), { total: 0, open: 0, done: 0 })
  assert.equal(run('add', 'Read').status, 0)
  assert.equal(run('add', 'Write').status, 0)
  assert.equal(run('done', '1').status, 0)
  assert.deepEqual(stats(), { total: 2, open: 1, done: 1 })
  assert.equal(run('reopen', '1').status, 0)
  assert.deepEqual(stats(), { total: 2, open: 2, done: 0 })
  assert.equal(run('stats', 'extra').status, 1)
})

test('assigns and replaces due dates while preserving undated task output', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'First').status, 0)
  assert.equal(run('add', 'Second').status, 0)
  assert.equal(run('schedule', '1', '2027-02-29').status, 1)
  assert.equal(run('schedule', '3', '2028-02-29').status, 1)
  assert.equal(run('schedule', '1', '2028-02-29').status, 0)
  assert.equal(run('schedule', '1', '2028-03-01').status, 0)
  const tasks = run('list').stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(tasks, [
    { id: 1, title: 'First', done: false, due: '2028-03-01' },
    { id: 2, title: 'Second', done: false }
  ])
})

test('agenda includes overdue and same-day pending tasks in due-date order', t => {
  const { run } = fixture(t)
  for (const title of ['Later', 'Today', 'Overdue', 'Finished', 'Unscheduled']) {
    assert.equal(run('add', title).status, 0)
  }
  for (const [id, date] of [['1', '2028-03-02'], ['2', '2028-03-01'], ['3', '2028-02-29'], ['4', '2028-02-29']]) {
    assert.equal(run('schedule', id, date).status, 0)
  }
  assert.equal(run('done', '4').status, 0)
  const result = run('agenda', '2028-03-01')
  assert.equal(result.status, 0)
  assert.deepEqual(result.stdout.trim().split('\n').map(line => JSON.parse(line).id), [3, 2])
  assert.equal(run('agenda', '2028-02-28').stdout, '')
  assert.equal(run('agenda', '2028-02-30').status, 1)
  const bounded = run('agenda-between', '2028-03-01', '2028-03-02')
  assert.equal(bounded.status, 0)
  assert.deepEqual(bounded.stdout.trim().split('\n').map(line => JSON.parse(line).id), [2, 1])
  assert.equal(run('agenda-between', '2028-03-02', '2028-03-01').status, 1)
  assert.equal(run('agenda-between', '2028-02-30', '2028-03-02').status, 1)
  const counts = run('due-stats', '2028-03-01')
  assert.equal(counts.status, 0)
  assert.deepEqual(JSON.parse(counts.stdout), { overdue: 1, due: 1, upcoming: 1, unscheduled: 1 })
  assert.equal(run('due-stats', '2028-02-30').status, 1)
})

test('unschedule is idempotent and keeps the pending task', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Read').status, 0)
  assert.equal(run('schedule', '1', '2028-02-29').status, 0)
  assert.equal(run('unschedule', '1').stdout.trim(), '1')
  assert.equal(run('unschedule', '1').status, 0)
  assert.equal(run('unschedule', '2').status, 1)
  assert.equal(run('agenda', '2028-02-29').stdout, '')
  assert.deepEqual(JSON.parse(run('list').stdout), { id: 1, title: 'Read', done: false })
})

test('defers a scheduled date across leap day and leaves invalid moves unchanged', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Review').status, 0)
  assert.equal(run('defer', '1', '2').status, 1)
  assert.equal(run('schedule', '1', '2028-02-28').status, 0)
  assert.equal(run('defer', '1', '2').stdout.trim(), '2028-03-01')
  assert.equal(run('defer', '1', '0').status, 1)
  assert.equal(run('defer', '1', '9999').status, 1)
  assert.equal(JSON.parse(run('list').stdout).due, '2028-03-01')
  assert.equal(run('schedule', '1', '9999-12-31').status, 0)
  assert.equal(run('defer', '1', '1').status, 1)
  assert.equal(JSON.parse(run('list').stdout).due, '9999-12-31')
})

test('exports a versioned snapshot with completion and due dates', t => {
  const { run } = fixture(t)
  assert.deepEqual(JSON.parse(run('export').stdout), { version: 1, tasks: [] })
  assert.equal(run('add', 'Read').status, 0)
  assert.equal(run('add', 'Write').status, 0)
  assert.equal(run('schedule', '1', '2028-02-29').status, 0)
  assert.equal(run('done', '2').status, 0)
  assert.deepEqual(JSON.parse(run('export').stdout), {
    version: 1,
    tasks: [
      { id: 1, title: 'Read', done: false, due: '2028-02-29' },
      { id: 2, title: 'Write', done: true }
    ]
  })
})

test('restores snapshot IDs, completion and due dates while protecting existing data', t => {
  const { file, run } = fixture(t)
  const snapshot = file + '.json'
  const task = { id: 7, title: 'Read', done: true, due: '2028-02-29' }
  writeFileSync(snapshot, JSON.stringify({ version: 1, tasks: [task, task] }))
  assert.equal(run('restore', snapshot).status, 1)
  assert.equal(existsSync(file), false)
  writeFileSync(snapshot, JSON.stringify({ version: 1, tasks: [task] }))
  assert.equal(run('restore', snapshot).stdout.trim(), '1')
  assert.equal(run('restore', snapshot).status, 1)
  assert.deepEqual(JSON.parse(run('export').stdout), { version: 1, tasks: [task] })
  assert.equal(run('add', 'Next').stdout.trim(), '8')
})

test('checks an existing ledger without creating missing files and detects invalid due dates', t => {
  const { file, run } = fixture(t)
  assert.equal(run('check').status, 1)
  assert.equal(existsSync(file), false)
  assert.equal(run('add', 'Read').status, 0)
  assert.deepEqual(JSON.parse(run('check').stdout), { ok: true, issues: [] })
  const db = new DatabaseSync(file)
  db.exec("INSERT INTO task_due VALUES (1, 'impossible')")
  db.close()
  const damaged = run('check')
  assert.equal(damaged.status, 1)
  assert.deepEqual(JSON.parse(damaged.stdout), { ok: false, issues: ['Invalid due date for task 1'] })
})

test('creates a SQLite backup without overwriting the source or an existing target', t => {
  const { file, run } = fixture(t)
  const target = file + '.backup'
  assert.equal(run('backup', target).status, 1)
  assert.equal(existsSync(file), false)
  assert.equal(run('add', 'Read').status, 0)
  assert.equal(run('backup', target).status, 0)
  assert.equal(run('add', 'Write').status, 0)
  assert.equal(run('backup', target).status, 1)
  assert.equal(run('backup', file).status, 1)
  const db = new DatabaseSync(target, { readOnly: true })
  assert.deepEqual(db.prepare('SELECT title FROM tasks ORDER BY id').all().map(task => task.title), ['Read'])
  db.close()
})

test('find matches normalized title fragments literally and includes finished tasks', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'Café plan 100%').status, 0)
  assert.equal(run('add', 'Cafe plan').status, 0)
  assert.equal(run('done', '1').status, 0)
  const match = run('find', 'CAFE\u0301')
  assert.equal(match.status, 0)
  assert.deepEqual(JSON.parse(match.stdout), { id: 1, title: 'Café plan 100%', done: true })
  assert.equal(JSON.parse(run('find', '%').stdout).id, 1)
  assert.equal(run('find', '-missing').stdout, '')
  assert.equal(run('find', ' ').status, 1)
})

test('applies completion batches atomically and deduplicates IDs in input order', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'First').status, 0)
  assert.equal(run('add', 'Second').status, 0)
  assert.match(run('done-many', '1', '4').stderr, /Task 4 not found/)
  assert.equal(run('list', 'done').stdout, '')
  assert.equal(run('done-many', '1', 'invalid').status, 1)
  assert.deepEqual(JSON.parse(run('done-many', '2', '1', '2').stdout), [2, 1])
  assert.deepEqual(JSON.parse(run('done-many', '2', '1').stdout), [2, 1])
  assert.deepEqual(JSON.parse(run('reopen-many', '2').stdout), [2])
  assert.equal(JSON.parse(run('list', 'done').stdout).id, 1)
})

test('show returns one task with due date and distinguishes missing IDs', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'First').status, 0)
  assert.equal(run('add', 'Second').status, 0)
  assert.equal(run('schedule', '2', '2028-02-29').status, 0)
  assert.equal(run('done', '2').status, 0)
  assert.deepEqual(JSON.parse(run('show', '2').stdout), { id: 2, title: 'Second', done: true, due: '2028-02-29' })
  const absent = run('show', '3')
  assert.equal(absent.status, 1)
  assert.equal(absent.stdout, '')
  assert.match(absent.stderr, /Task 3 not found/)
})

test('lists just the requested due date and excludes completed tasks', t => {
  const { run } = fixture(t)
  for (const title of ['Earlier', 'On day', 'Completed']) assert.equal(run('add', title).status, 0)
  assert.equal(run('schedule', '1', '2026-07-05').status, 0)
  assert.equal(run('schedule-many', '2026-07-06', '2', '3').status, 0)
  assert.equal(run('done', '3').status, 0)
  const result = run('due-on', '2026-07-06')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).id, 2)
  assert.equal(run('due-on', '2026-07-07').stdout, '')
})

test('lists only pending tasks without due dates', t => {
  const { run } = fixture(t)
  for (const title of ['Pending', 'Scheduled', 'Finished']) assert.equal(run('add', title).status, 0)
  assert.equal(run('schedule', '2', '2028-03-01').status, 0)
  assert.equal(run('done', '3').status, 0)
  assert.deepEqual(JSON.parse(run('unscheduled').stdout), { id: 1, title: 'Pending', done: false })
  assert.equal(run('unschedule', '2').status, 0)
  assert.deepEqual(run('unscheduled').stdout.trim().split('\n').map(line => JSON.parse(line).id), [1, 2])
})

test('due-stats reports zeroes in an empty ledger', t => {
  const { run } = fixture(t)
  assert.deepEqual(JSON.parse(run('due-stats', '2028-02-29').stdout),
    { overdue: 0, due: 0, upcoming: 0, unscheduled: 0 })
})

test('schedules one date across multiple IDs and rolls back if any task is missing', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'First').status, 0)
  assert.equal(run('add', 'Second').status, 0)
  assert.equal(run('schedule', '1', '2028-02-01').status, 0)
  assert.match(run('schedule-many', '2028-02-29', '1', '999').stderr, /Task 999 not found/)
  assert.equal(JSON.parse(run('show', '1').stdout).due, '2028-02-01')
  assert.equal(run('schedule-many', '2028-02-30', '1', '2').status, 1)
  assert.deepEqual(JSON.parse(run('schedule-many', '2028-02-29', '2', '1', '2').stdout), [2, 1])
  assert.equal(JSON.parse(run('show', '2').stdout).due, '2028-02-29')
})

test('clears due dates in one transaction and retains undated tasks on repeat', t => {
  const { run } = fixture(t)
  assert.equal(run('add', 'First').status, 0)
  assert.equal(run('add', 'Second').status, 0)
  assert.equal(run('schedule-many', '2028-02-29', '1', '2').status, 0)
  assert.match(run('unschedule-many', '1', '9').stderr, /Task 9 not found/)
  assert.equal(JSON.parse(run('show', '1').stdout).due, '2028-02-29')
  assert.deepEqual(JSON.parse(run('unschedule-many', '2', '1', '2').stdout), [2, 1])
  assert.equal(run('agenda', '2028-02-29').stdout, '')
  assert.equal(run('unschedule-many', '1', '2').status, 0)
  assert.equal(JSON.parse(run('stats').stdout).open, 2)
})

test('rejects invalid commands before touching disk and reports missing IDs', t => {
  const { file, run } = fixture(t)
  assert.equal(run('add', '  ').status, 1)
  assert.equal(run('done', '1.5').status, 1)
  assert.equal(run('constructor').status, 1)
  assert.equal(existsSync(file), false)
  const result = run('done', '7')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Task not found/)
})
