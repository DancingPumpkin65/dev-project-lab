const express = require('express');

const router = express.Router();

router.get('/units', async (req, res, next) => {
    try {
        const { unitCatalog } = await import('../projects/unit-converter/convert.mjs');
        return res.json(unitCatalog());
    } catch (error) {
        return next(error);
    }
});

router.get('/targets', async (req, res, next) => {
    const { from } = req.query;
    if (typeof from !== 'string' || !from) return res.status(400).json({ error: 'Provide one source unit symbol' });
    let compatibleTargets;
    try {
        ({ compatibleTargets } = await import('../projects/unit-converter/convert.mjs'));
    } catch (error) {
        return next(error);
    }
    try {
        return res.json({ from, targets: compatibleTargets(from) });
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

router.post('/convert', async (req, res, next) => {
    const { value, from, to } = req.body ?? {};
    if (!Number.isFinite(value) || typeof from !== 'string' || typeof to !== 'string') {
        return res.status(400).json({ error: 'Provide a finite numeric value and two unit symbols' });
    }
    let convert;
    try {
        ({ convert } = await import('../projects/unit-converter/convert.mjs'));
    } catch (error) {
        return next(error);
    }
    try {
        return res.json({ value, from, to, result: convert(value, from, to) });
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

module.exports = router;
