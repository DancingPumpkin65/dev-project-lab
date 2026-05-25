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
    res.attachment('inventory.json').json(itemModel.getAllItems());
});

router.post('/preview', (req, res) => {
    const snapshot = inspectSnapshot(req.body);
    if (!snapshot.items) return res.status(400).json(snapshot);
    const existing = itemModel.getAllItems();
    return res.json({ items: snapshot.items.length, existing: existing.length, canRestore: existing.length === 0 });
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
