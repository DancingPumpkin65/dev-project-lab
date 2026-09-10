const express = require('express');

const router = express.Router();

router.post('/report', async (req, res, next) => {
    const { bookings, from, until } = req.body ?? {};
    if (!Array.isArray(bookings) || bookings.length > 200) {
        return res.status(400).json({ error: 'Provide a bookings array of at most 200 entries' });
    }
    if ((from === undefined) !== (until === undefined)) {
        return res.status(400).json({ error: 'Provide both window bounds or neither' });
    }

    let bookingCheck;
    try {
        bookingCheck = await import('../projects/booking-check/check.mjs');
    } catch (error) {
        return next(error);
    }
    try {
        if (from === undefined) return res.json({ conflicts: bookingCheck.findConflicts(bookings, { details: true }) });
        return res.json({ open: bookingCheck.findOpenTimes(bookings, from, until) });
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

module.exports = router;
