const { DatabaseSync } = require('node:sqlite');

function createStore(initial, file) {
    if (!file) {
        const items = initial;
        return { read: () => items, change: operation => operation(items) };
    }

    const db = new DatabaseSync(file);
    db.exec(`
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS inventory (
            singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
            items TEXT NOT NULL CHECK (json_valid(items) AND json_type(items) = 'array')
        ) STRICT;
    `);
    db.prepare('INSERT OR IGNORE INTO inventory VALUES (1, ?)').run(JSON.stringify(initial));
    const load = db.prepare('SELECT items FROM inventory WHERE singleton = 1');
    const save = db.prepare('UPDATE inventory SET items = ? WHERE singleton = 1');

    function read() {
        return JSON.parse(load.get().items);
    }

    function change(operation) {
        db.exec('BEGIN IMMEDIATE');
        try {
            const items = read();
            const result = operation(items);
            if (result) save.run(JSON.stringify(items));
            db.exec('COMMIT');
            return result;
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    return { read, change };
}

module.exports = { createStore };
