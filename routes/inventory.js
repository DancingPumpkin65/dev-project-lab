const { createHash } = require('node:crypto');
const express = require('express');
const itemModel = require('../models/itemModel');

const router = express.Router();

function inspectSnapshot(entries) {
    if (!Array.isArray(entries)) return { error: 'Provide an array of inventory items' };
    const items = [];
    for (const [index, entry] of entries.entries()) {
        const { id, name } = entry ?? {};
        if (!(typeof id === 'string' && id.trim() || Number.isFinite(id)) ||
            typeof name !== 'string' || !name.trim()) {
            return { error: 'Provide a valid id and name', item: index + 1 };
        }
        if (items.some(item => item.id == id)) return { error: 'Duplicate item ID', item: index + 1 };
        items.push({ id, name });
    }
    return { items };
}

router.get('/readiness', (req, res) => {
    try {
        itemModel.getAllItems();
        return res.json({ ready: true });
    } catch {
        return res.status(503).json({ ready: false });
    }
});

router.get('/export', (req, res) => {
    const content = Buffer.from(JSON.stringify(itemModel.getAllItems()), 'utf8');
    const digest = createHash('sha256').update(content).digest('base64');
    res.attachment('inventory.json').set('Content-Digest', `sha-256=:${digest}:`).send(content);
});

function csvCell(value) {
    let text = String(value);
    if (typeof value === 'string' && /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
}

router.get('/export.csv', (req, res) => {
    const rows = itemModel.getAllItems().map(({ id, name }) => [csvCell(id), csvCell(name)].join(','));
    const content = Buffer.from(['id,name', ...rows, ''].join('\r\n'), 'utf8');
    const digest = createHash('sha256').update(content).digest('base64');
    res.attachment('inventory.csv').set('Content-Type', 'text/csv; charset=utf-8');
    return res.set('Content-Digest', `sha-256=:${digest}:`).send(content);
});

router.post('/preview', (req, res) => {
    const snapshot = inspectSnapshot(req.body);
    if (!snapshot.items) return res.status(400).json(snapshot);
    return res.json(itemModel.previewRestore(snapshot.items));
});

router.post('/compare', (req, res) => {
    const snapshot = inspectSnapshot(req.body);
    if (!snapshot.items) return res.status(400).json(snapshot);
    const current = new Map(itemModel.getAllItems().map(item => [item.id, item]));
    const desired = new Map(snapshot.items.map(item => [item.id, item]));
    const added = snapshot.items.filter(item => !current.has(item.id));
    const removed = [...current.values()].filter(item => !desired.has(item.id));
    const changed = snapshot.items.filter(item => current.has(item.id) && current.get(item.id).name !== item.name)
        .map(item => ({ id: item.id, before: current.get(item.id).name, after: item.name }));
    return res.json({ equal: !added.length && !removed.length && !changed.length, added, removed, changed });
});

router.post('/merge', (req, res) => {
    const snapshot = inspectSnapshot(req.body);
    if (!snapshot.items) return res.status(400).json(snapshot);
    const result = itemModel.mergeItems(snapshot.items);
    if (Object.hasOwn(result, 'conflict')) {
        return res.status(409).json({ error: 'Snapshot conflicts with an existing item', id: result.conflict });
    }
    return res.json(result);
});

router.post('/restore', (req, res) => {
    const snapshot = inspectSnapshot(req.body);
    if (!snapshot.items) return res.status(400).json(snapshot);
    if (itemModel.restoreItems(snapshot.items) === false) {
        return res.status(409).json({ error: 'Restore requires an empty inventory' });
    }
    return res.json({ restored: snapshot.items.length });
});

module.exports = router;
