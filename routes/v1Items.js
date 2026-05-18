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
    const items = itemModel.getAllItems();
    return res.json({ items: items.slice(offset, offset + limit), total: items.length, limit, offset });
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
    if (itemModel.itemExists(id)) return res.status(409).json({ error: 'Item ID already exists' });
    const item = itemModel.addItem(id, name);
    return res.location(`${req.baseUrl}/${encodeURIComponent(id)}`).status(201).json(item);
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
