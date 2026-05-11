import { DatabaseSync } from 'node:sqlite'

const [file, command, ...args] = process.argv.slice(2)
let database
try {
  const value = args.join(' ').trim()
  const id = Number(args[0])
  const validId = /^[1-9][0-9]*$/.test(args[0] ?? '') && Number.isSafeInteger(id)
  const newTitle = args.slice(1).join(' ').trim()
  const listFilter = args.length === 1 ? { open: 0, done: 1 }[value] : undefined
  const valid = {
    add: Boolean(value),
    list: args.length === 0 || Number.isInteger(listFilter),
    done: validId && args.length === 1,
    reopen: validId && args.length === 1,
    rename: validId && Boolean(newTitle),
    stats: args.length === 0
  }
  if (!file || !Object.hasOwn(valid, command) || !valid[command]) {
    throw new Error('Usage: node tasks.mjs DATABASE (add TEXT | list [open|done] | done ID | reopen ID | rename ID TEXT | stats)')
  }

  database = new DatabaseSync(file)
  database.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1))
    ) STRICT;
  `)

  switch (command) {
    case 'add': {
      const result = database.prepare('INSERT INTO tasks (title) VALUES (?)').run(value)
      console.log(result.lastInsertRowid)
      break
    }
    case 'list': {
      const tasks = database.prepare(
        'SELECT id, title, done FROM tasks WHERE (? IS NULL OR done = ?) ORDER BY id'
      )
      const filter = listFilter ?? null
      for (const task of tasks.iterate(filter, filter)) {
        console.log(JSON.stringify({ ...task, done: Boolean(task.done) }))
      }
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
