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

module.exports = router;
