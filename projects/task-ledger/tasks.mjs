import { linkSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function formatTask({ id, title, done, due }) {
  return { id, title, done: Boolean(done), ...(due && { due }) }
}

function printTasks(tasks) {
  for (const task of tasks) console.log(JSON.stringify(formatTask(task)))
}

function readSnapshot(path) {
  const snapshot = JSON.parse(readFileSync(path, 'utf8'))
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.tasks)) throw new Error('Invalid snapshot version or format')
  const ids = new Set()
  for (const [index, task] of snapshot.tasks.entries()) {
    if (!Number.isSafeInteger(task?.id) || task.id < 1 || ids.has(task.id) ||
        typeof task.title !== 'string' || !task.title.trim() || typeof task.done !== 'boolean' ||
        (task.due !== undefined && !isDate(task.due))) {
      throw new Error(`Invalid snapshot task ${index + 1}`)
    }
    ids.add(task.id)
  }
  return snapshot.tasks
}

function restore(database, tasks) {
  database.exec('BEGIN IMMEDIATE')
  try {
    if (database.prepare('SELECT 1 FROM tasks LIMIT 1').get()) throw new Error('Restore requires an empty ledger')
    const insert = database.prepare('INSERT INTO tasks (id, title, done) VALUES (?, ?, ?)')
    const schedule = database.prepare('INSERT INTO task_due (task_id, date) VALUES (?, ?)')
    for (const task of tasks) {
      insert.run(task.id, task.title, Number(task.done))
      if (task.due) schedule.run(task.id, task.due)
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

function backup(database, path) {
  database.prepare('SELECT id, title, done FROM tasks LIMIT 0').get()
  const target = resolve(path)
  const folder = mkdtempSync(join(dirname(target), '.task-backup-'))
  const staged = join(folder, 'backup.sqlite')
  try {
    database.prepare('VACUUM INTO ?').run(staged)
    linkSync(staged, target)
  } finally {
    try {
      unlinkSync(staged)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    rmdirSync(folder)
  }
}

function setBatchStatus(database, ids, done) {
  const update = database.prepare('UPDATE tasks SET done = ? WHERE id = ?')
  database.exec('BEGIN IMMEDIATE')
  try {
    for (const id of ids) {
      if (!update.run(done, id).changes) throw new Error(`Task ${id} not found`)
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

const [file, command, ...args] = process.argv.slice(2)
let database
try {
  const value = args.join(' ').trim()
  const id = Number(args[0])
  const isId = value => /^[1-9][0-9]*$/.test(value ?? '') && Number.isSafeInteger(Number(value))
  const validId = isId(args[0])
  const validIds = args.length > 0 && args.every(isId)
  const newTitle = args.slice(1).join(' ').trim()
  const days = Number(args[1])
  const validDays = /^[1-9][0-9]*$/.test(args[1] ?? '') && Number.isSafeInteger(days) && days <= 3660
  const listFilter = args.length === 1 ? { open: 0, done: 1 }[value] : undefined
  const valid = {
    add: Boolean(value),
    'add-due-many': args.length > 1 && isDate(args[0]) && args.slice(1).every(title => Boolean(title.trim())),
    'add-many': args.length > 0 && args.every(title => Boolean(title.trim())),
    'add-due': isDate(args[0]) && Boolean(newTitle),
    find: Boolean(value),
    'find-open': Boolean(value),
    'find-done': Boolean(value),
    show: validId && args.length === 1,
    duplicate: validId && args.length === 1,
    list: args.length === 0 || Number.isInteger(listFilter),
    'list-json': args.length === 0 || Number.isInteger(listFilter),
    done: validId && args.length === 1,
    reopen: validId && args.length === 1,
    'done-many': validIds,
    'reopen-many': validIds,
    rename: validId && Boolean(newTitle),
    stats: args.length === 0,
    scheduled: args.length === 0 || Number.isInteger(listFilter),
    unscheduled: args.length === 0 || (args.length === 1 && (Number.isInteger(listFilter) || value === 'all')),
    'due-stats': args.length === 1 && isDate(args[0]),
    export: args.length === 0,
    check: args.length === 0,
    backup: args.length === 1 && Boolean(args[0]),
    restore: args.length === 1 && Boolean(args[0]),
    schedule: validId && args.length === 2 && isDate(args[1]),
    'schedule-many': args.length > 1 && isDate(args[0]) && args.slice(1).every(isId),
    'due-on': args.length === 1 && isDate(args[0]),
    next: args.length === 0,
    upcoming: args.length === 1 && isDate(args[0]),
    overdue: args.length === 1 && isDate(args[0]),
    agenda: args.length === 1 && isDate(args[0]),
    'due-calendar': args.length === 2 && args.every(isDate) && args[0] <= args[1],
    'agenda-json': args.length === 2 && args.every(isDate) && args[0] <= args[1],
    'agenda-between': args.length === 2 && args.every(isDate) && args[0] <= args[1],
    unschedule: validId && args.length === 1,
    'unschedule-many': validIds,
    'move-date': args.length === 2 && args.every(isDate),
    'defer-many': /^[1-9][0-9]*$/.test(args[0] ?? '') && id <= 3660 && args.length > 1 && args.slice(1).every(isId),
    defer: validId && args.length === 2 && validDays
  }
  if (!file || !Object.hasOwn(valid, command) || !valid[command]) {
    throw new Error('Usage: node tasks.mjs DATABASE (add TEXT | add-due DATE TEXT | add-many TITLE... | add-due-many DATE TITLE... | find TEXT | find-open TEXT | find-done TEXT | show ID | duplicate ID | list [open|done] | list-json [open|done] | done ID | reopen ID | done-many ID... | reopen-many ID... | rename ID TEXT | stats | due-stats DATE | scheduled [open|done] | unscheduled [open|done|all] | schedule ID DATE | schedule-many DATE ID... | due-on DATE | overdue DATE | upcoming DATE | next | agenda DATE | agenda-between START END | agenda-json START END | due-calendar START END | unschedule ID | unschedule-many ID... | move-date OLD NEW | defer ID DAYS | defer-many DAYS ID... | export | restore SNAPSHOT.json | check | backup FILE)')
  }

  const snapshot = command === 'restore' ? readSnapshot(args[0]) : undefined
  const readOnly = command === 'check' || command === 'backup'
  database = new DatabaseSync(file, { readOnly })
  if (!readOnly) database.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS task_due (
      task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      date TEXT NOT NULL
    ) STRICT;
  `)

  switch (command) {
    case 'add': {
      const result = database.prepare('INSERT INTO tasks (title) VALUES (?)').run(value)
      console.log(result.lastInsertRowid)
      break
    }
    case 'add-many':
    case 'add-due-many': {
      const insert = database.prepare('INSERT INTO tasks (title) VALUES (?)')
      const scheduled = command === 'add-due-many'
      const titles = scheduled ? args.slice(1) : args
      const addDue = scheduled ? database.prepare('INSERT INTO task_due (task_id, date) VALUES (?, ?)') : null
      database.exec('BEGIN')
      let ids
      try {
        ids = titles.map(title => {
          const { lastInsertRowid } = insert.run(title.trim())
          if (addDue) addDue.run(lastInsertRowid, args[0])
          return lastInsertRowid
        })
        database.exec('COMMIT')
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
      console.log(JSON.stringify(ids))
      break
    }
    case 'add-due': {
      database.exec('BEGIN')
      try {
        const { lastInsertRowid } = database.prepare('INSERT INTO tasks (title) VALUES (?)').run(newTitle)
        database.prepare('INSERT INTO task_due (task_id, date) VALUES (?, ?)').run(lastInsertRowid, args[0])
        database.exec('COMMIT')
        console.log(lastInsertRowid)
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
      break
    }
    case 'list':
    case 'list-json': {
      const tasks = database.prepare(
        `SELECT id, title, done, date AS due FROM tasks LEFT JOIN task_due ON id = task_id
         WHERE (? IS NULL OR done = ?) ORDER BY id`
      )
      const filter = listFilter ?? null
      if (command === 'list-json') console.log(JSON.stringify(tasks.all(filter, filter).map(formatTask)))
      else printTasks(tasks.iterate(filter, filter))
      break
    }
    case 'duplicate': {
      const result = database.prepare('INSERT INTO tasks (title) SELECT title FROM tasks WHERE id = ?').run(id)
      if (!result.changes) throw new Error(`Task ${id} not found`)
      console.log(result.lastInsertRowid)
      break
    }
    case 'show': {
      const task = database.prepare(`
        SELECT id, title, done, date AS due FROM tasks LEFT JOIN task_due ON id = task_id WHERE id = ?
      `).get(id)
      if (!task) throw new Error(`Task ${id} not found`)
      console.log(JSON.stringify(formatTask(task)))
      break
    }
    case 'find':
    case 'find-open':
    case 'find-done': {
      const status = command === 'find' ? null : Number(command === 'find-done')
      const term = value.normalize('NFC').toLowerCase()
      const rows = database.prepare(`
        SELECT id, title, done, date AS due FROM tasks LEFT JOIN task_due ON id = task_id
        WHERE (? IS NULL OR done = ?) ORDER BY id
      `).iterate(status, status)
      printTasks((function* () {
        for (const task of rows) {
          if (task.title.normalize('NFC').toLowerCase().includes(term)) yield task
        }
      })())
      break
    }
    case 'backup': {
      backup(database, args[0])
      console.log(args[0])
      break
    }
    case 'check': {
      const issues = database.prepare('PRAGMA integrity_check').all()
        .map(row => row.integrity_check).filter(message => message !== 'ok')
      for (const row of database.prepare('PRAGMA foreign_key_check').all()) {
        issues.push(`Broken reference in ${row.table} at row ${row.rowid}`)
      }
      database.prepare('SELECT id, title, done FROM tasks LIMIT 0').get()
      if (database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'task_due' AND type = 'table'").get()) {
        for (const row of database.prepare('SELECT task_id, date FROM task_due').iterate()) {
          if (!isDate(row.date)) issues.push(`Invalid due date for task ${row.task_id}`)
        }
      }
      console.log(JSON.stringify({ ok: issues.length === 0, issues }))
      if (issues.length) process.exitCode = 1
      break
    }
    case 'export': {
      const tasks = database.prepare(`
        SELECT id, title, done, date AS due FROM tasks LEFT JOIN task_due ON id = task_id ORDER BY id
      `).all()
      console.log(JSON.stringify({ version: 1, tasks: tasks.map(formatTask) }, null, 2))
      break
    }
    case 'restore': {
      restore(database, snapshot)
      console.log(snapshot.length)
      break
    }
    case 'scheduled': {
      const filter = listFilter ?? null
      const tasks = database.prepare(`
        SELECT id, title, done, date AS due FROM task_due JOIN tasks ON id = task_id
        WHERE (? IS NULL OR done = ?) ORDER BY date, id
      `)
      printTasks(tasks.iterate(filter, filter))
      break
    }
    case 'unscheduled': {
      const tasks = database.prepare(`
        SELECT id, title, done FROM tasks LEFT JOIN task_due ON id = task_id
        WHERE task_id IS NULL AND (? IS NULL OR done = ?) ORDER BY id
      `)
      const filter = value === 'all' ? null : listFilter ?? 0
      printTasks(tasks.iterate(filter, filter))
      break
    }
    case 'next': {
      const tasks = database.prepare(`
        SELECT id, title, done, date AS due FROM task_due JOIN tasks ON id = task_id
        WHERE done = 0 ORDER BY date, id LIMIT 1
      `)
      printTasks(tasks.iterate())
      break
    }
    case 'upcoming': {
      const tasks = database.prepare(`
        SELECT id, title, done, date AS due FROM task_due JOIN tasks ON id = task_id
        WHERE done = 0 AND date > ? ORDER BY date, id
      `)
      printTasks(tasks.iterate(args[0]))
      break
    }
    case 'overdue': {
      const tasks = database.prepare(`
        SELECT id, title, done, date AS due FROM task_due JOIN tasks ON id = task_id
        WHERE done = 0 AND date < ? ORDER BY date, id
      `)
      printTasks(tasks.iterate(args[0]))
      break
    }
    case 'agenda':
    case 'agenda-between':
    case 'agenda-json':
    case 'due-on': {
      const [start, end] = command === 'agenda' ? [null, args[0]] : command === 'due-on' ? [args[0], args[0]] : args
      const tasks = database.prepare(`
        SELECT id, title, done, date AS due FROM task_due JOIN tasks ON id = task_id
        WHERE done = 0 AND date <= ? AND (? IS NULL OR date >= ?) ORDER BY date, id
      `)
      if (command === 'agenda-json') console.log(JSON.stringify(tasks.all(end, start, start).map(formatTask)))
      else printTasks(tasks.iterate(end, start, start))
      break
    }
    case 'schedule':
    case 'schedule-many': {
      const single = command === 'schedule'
      const date = single ? args[1] : args[0]
      const ids = single ? [id] : [...new Set(args.slice(1).map(Number))]
      const update = database.prepare(`
        INSERT INTO task_due (task_id, date)
        SELECT id, ? FROM tasks WHERE id = ?
        ON CONFLICT (task_id) DO UPDATE SET date = excluded.date
      `)
      database.exec('BEGIN IMMEDIATE')
      try {
        for (const taskId of ids) {
          if (!update.run(date, taskId).changes) {
            throw new Error(single ? 'Task not found' : `Task ${taskId} not found`)
          }
        }
        database.exec('COMMIT')
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
      console.log(single ? id : JSON.stringify(ids))
      break
    }
    case 'move-date': {
      const [oldDate, newDate] = args
      const rows = database.prepare(`
        UPDATE task_due SET date = ?
        WHERE date = ? AND task_id IN (SELECT id FROM tasks WHERE done = 0)
        RETURNING task_id
      `).all(newDate, oldDate)
      console.log(JSON.stringify(rows.map(row => row.task_id).sort((a, b) => a - b)))
      break
    }
    case 'defer':
    case 'defer-many': {
      const update = database.prepare(`
        UPDATE task_due SET date = date(date, :modifier)
        WHERE task_id = :id AND date(date, :modifier) IS NOT NULL
        RETURNING date
      `)
      if (command === 'defer') {
        const result = update.get({ modifier: `+${days} days`, id })
        if (!result) throw new Error('Task has no due date or the new date is out of range')
        console.log(result.date)
        break
      }
      const ids = [...new Set(args.slice(1).map(Number))]
      database.exec('BEGIN IMMEDIATE')
      let results
      try {
        results = ids.map(taskId => {
          const result = update.get({ modifier: `+${id} days`, id: taskId })
          if (!result) throw new Error(`Task ${taskId} has no due date or the new date is out of range`)
          return { id: taskId, due: result.date }
        })
        database.exec('COMMIT')
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
      console.log(JSON.stringify(results))
      break
    }
    case 'unschedule':
    case 'unschedule-many': {
      const single = command === 'unschedule'
      const ids = single ? [id] : [...new Set(args.map(Number))]
      const exists = database.prepare('SELECT id FROM tasks WHERE id = ?')
      const remove = database.prepare('DELETE FROM task_due WHERE task_id = ?')
      database.exec('BEGIN IMMEDIATE')
      try {
        for (const taskId of ids) {
          if (!exists.get(taskId)) throw new Error(single ? 'Task not found' : `Task ${taskId} not found`)
          remove.run(taskId)
        }
        database.exec('COMMIT')
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
      console.log(single ? id : JSON.stringify(ids))
      break
    }
    case 'due-calendar': {
      const rows = database.prepare(`
        SELECT date AS due,
          count(*) FILTER (WHERE done = 0) AS open,
          count(*) FILTER (WHERE done = 1) AS done
        FROM task_due JOIN tasks ON id = task_id
        WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date
      `).all(...args)
      console.log(JSON.stringify(rows))
      break
    }
    case 'due-stats': {
      const counts = database.prepare(`
        SELECT count(*) FILTER (WHERE date < :day) AS overdue,
          count(*) FILTER (WHERE date = :day) AS due,
          count(*) FILTER (WHERE date > :day) AS upcoming,
          count(*) FILTER (WHERE date IS NULL) AS unscheduled
        FROM tasks LEFT JOIN task_due ON id = task_id WHERE done = 0
      `).get({ day: args[0] })
      console.log(JSON.stringify(counts))
      break
    }
    case 'stats': {
      const counts = database.prepare(
        'SELECT count(*) AS total, count(*) FILTER (WHERE done = 1) AS done FROM tasks'
      ).get()
      console.log(JSON.stringify({ total: counts.total, open: counts.total - counts.done, done: counts.done }))
      break
    }
    case 'rename': {
      const result = database.prepare('UPDATE tasks SET title = ? WHERE id = ?').run(newTitle, id)
      if (!result.changes) throw new Error('Task not found')
      console.log(id)
      break
    }
    case 'done-many':
    case 'reopen-many': {
      const ids = [...new Set(args.map(Number))]
      setBatchStatus(database, ids, Number(command === 'done-many'))
      console.log(JSON.stringify(ids))
      break
    }
    case 'done':
    case 'reopen': {
      const done = Number(command === 'done')
      const result = database.prepare('UPDATE tasks SET done = ? WHERE id = ?').run(done, id)
      if (!result.changes) throw new Error('Task not found')
      console.log(id)
      break
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  database?.close()
}
