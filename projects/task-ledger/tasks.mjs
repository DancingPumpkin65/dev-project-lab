import { DatabaseSync } from 'node:sqlite'

const [file, command, ...args] = process.argv.slice(2)
let database
try {
  const value = args.join(' ').trim()
  const id = Number(value)
  const validId = args.length === 1 && /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(id)
  const valid = {
    add: Boolean(value),
    list: args.length === 0,
    done: validId,
    reopen: validId
  }
  if (!file || !Object.hasOwn(valid, command) || !valid[command]) {
    throw new Error('Usage: node tasks.mjs DATABASE (add TEXT | list | done ID | reopen ID)')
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
      for (const task of database.prepare('SELECT id, title, done FROM tasks ORDER BY id').iterate()) {
        console.log(JSON.stringify({ ...task, done: Boolean(task.done) }))
      }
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
