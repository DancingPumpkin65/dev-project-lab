const express = require('express');
const itemModel = require('../models/itemModel');

const router = express.Router();

function integer(value, fallback, maximum) {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d+$/.test(value)) return NaN;
    const number = Number(value);
    return Number.isSafeInteger(number) && number <= maximum ? number : NaN;
}

router.get('/', (req, res) => {
    const limit = integer(req.query.limit, 25, 100);
    const offset = integer(req.query.offset, 0, Number.MAX_SAFE_INTEGER);
    if (!limit || !Number.isSafeInteger(offset)) {
        return res.status(400).json({ error: 'Use a limit from 1 to 100 and a nonnegative offset' });
    }
    const { q, sort } = req.query;
    if (sort !== undefined && !['name', '-name'].includes(sort)) {
        return res.status(400).json({ error: 'Sort must be name or -name' });
    }
    if (q !== undefined && (typeof q !== 'string' || !q.trim() || q.length > 120)) {
        return res.status(400).json({ error: 'Use one nonblank search term up to 120 characters' });
    }
    const term = q?.trim().normalize('NFC').toLowerCase();
    const inventory = itemModel.getAllItems();
    const items = term
        ? inventory.filter(item => item.name.normalize('NFC').toLowerCase().includes(term))
        : inventory;
    const ordered = sort === undefined ? items : items.slice().sort((left, right) => {
        const a = left.name.normalize('NFC').toLowerCase();
        const b = right.name.normalize('NFC').toLowerCase();
        const direction = sort === 'name' ? 1 : -1;
        return a < b ? -direction : a > b ? direction : 0;
    });
    return res.json({ items: ordered.slice(offset, offset + limit), total: items.length, limit, offset });
});

router.get('/:id', (req, res) => {
    const item = itemModel.findItem(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    return res.json(item);
});

function validId(id) {
    return Number.isSafeInteger(id) && id > 0 ||
        typeof id === 'string' && id.length <= 64 && /^[a-z0-9][a-z0-9_-]*$/i.test(id);
}

function itemName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    return name.length > 0 && name.length <= 120 ? name : undefined;
}

router.post('/', (req, res) => {
    const { id } = req.body ?? {};
    const name = itemName(req.body?.name);
    if (!validId(id) || !name) return res.status(400).json({ error: 'Provide a valid id and name' });
    const item = itemModel.addItem(id, name);
    if (!item) return res.status(409).json({ error: 'Item ID already exists' });
    return res.location(`${req.baseUrl}/${encodeURIComponent(id)}`).status(201).json(item);
});

router.post('/bulk', (req, res) => {
    const entries = req.body;
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 100) {
        return res.status(400).json({ error: 'Provide an array of 1 to 100 items' });
    }
    const items = [];
    for (const [index, entry] of entries.entries()) {
        const id = entry?.id;
        const name = itemName(entry?.name);
        if (!validId(id) || !name) {
            return res.status(400).json({ error: 'Provide a valid id and name', item: index + 1 });
        }
        items.push({ id, name });
    }
    const result = itemModel.addItems(items);
    if (!result.items) return res.status(409).json({ error: 'Item ID already exists', id: result.conflict });
    return res.status(201).json(result);
});

router.patch('/:id', (req, res) => {
    const name = itemName(req.body?.name);
    if (!name) return res.status(400).json({ error: 'Provide a valid name' });
    const item = itemModel.renameItem(req.params.id, name);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    return res.json(item);
});

router.delete('/:id', (req, res) => {
    if (!itemModel.deleteItem(req.params.id)) return res.status(404).json({ error: 'Item not found' });
    return res.status(204).end();
});

module.exports = router;
