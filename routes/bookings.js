const express = require('express');

const router = express.Router();

router.post('/report', async (req, res, next) => {
    const { bookings, from, until, resource, minMinutes, bufferMinutes, slotMinutes, utilization, byResource } = req.body ?? {};
    if (!Array.isArray(bookings) || bookings.length > 200) {
        return res.status(400).json({ error: 'Provide a bookings array of at most 200 entries' });
    }
    if ((from === undefined) !== (until === undefined)) {
        return res.status(400).json({ error: 'Provide both window bounds or neither' });
    }

    if (resource !== undefined && (typeof resource !== 'string' || !resource.trim() || resource.length > 120)) {
        return res.status(400).json({ error: 'Provide a nonblank resource name up to 120 characters' });
    }
    if (utilization !== undefined && typeof utilization !== 'boolean') {
        return res.status(400).json({ error: 'Utilization must be a boolean' });
    }
    if (from === undefined && (minMinutes !== undefined || bufferMinutes !== undefined || slotMinutes !== undefined || utilization)) {
        return res.status(400).json({ error: 'Duration and buffer options require a window' });
    }

    if (byResource !== undefined && (typeof byResource !== 'boolean' || (byResource && (!utilization || resource !== undefined)))) {
        return res.status(400).json({ error: 'Per-resource reports require utilization without a resource filter' });
    }
    if (utilization && (slotMinutes !== undefined || minMinutes !== undefined)) {
        return res.status(400).json({ error: 'Utilization does not accept duration filters' });
    }
    if (slotMinutes !== undefined && minMinutes !== undefined) {
        return res.status(400).json({ error: 'Choose a slot duration or a minimum interval, not both' });
    }

    let bookingCheck;
    try {
        bookingCheck = await import('../projects/booking-check/check.mjs');
    } catch (error) {
        return next(error);
    }
    try {
        if (from === undefined) return res.json({ conflicts: bookingCheck.findConflicts(bookings, { details: true, resource }) });
        if (byResource) return res.json({
            resources: bookingCheck.measureResourceUtilization(bookings, from, until, { bufferMinutes })
        });
        if (utilization) return res.json({
            utilization: bookingCheck.measureUtilization(bookings, from, until, { resource, bufferMinutes })
        });
        if (slotMinutes !== undefined) return res.json({
            slots: bookingCheck.findSlots(bookings, from, until, slotMinutes,
                { resource, bufferMinutes, limit: 5, stepMinutes: 15 })
        });
        return res.json({ open: bookingCheck.findOpenTimes(bookings, from, until, { resource, minMinutes, bufferMinutes }) });
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

router.post('/export', async (req, res, next) => {
    const { bookings } = req.body ?? {};
    if (!Array.isArray(bookings) || bookings.length > 200) {
        return res.status(400).json({ error: 'Provide a bookings array of at most 200 entries' });
    }
    let normalizeSchedule;
    try {
        ({ normalizeSchedule } = await import('../projects/booking-check/check.mjs'));
    } catch (error) {
        return next(error);
    }
    try {
        const normalized = normalizeSchedule(bookings);
        return res.attachment('bookings.json').json(normalized);
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

module.exports = router;
