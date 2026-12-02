const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { join } = require('node:path');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const test = require('node:test');

test('inventory modifications survive reopening the SQLite file', t => {
    const dir = mkdtempSync(join(tmpdir(), 'item-inventory-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'items.sqlite');
    const model = join(__dirname, '..', 'models', 'itemModel.js');
    const run = (source, seed = 'demo', database = file) => require('node:child_process').execFileSync(process.execPath,
        ['-e', `const model = require(${JSON.stringify(model)}); ${source}`],
        { env: { ...process.env, ITEM_DB: database, ITEM_SEED: seed }, encoding: 'utf8' });
    run("model.addItem(7, 'Pencils'); model.renameItem(7, 'Pens'); model.deleteItem(1)");
    assert.deepEqual(JSON.parse(run('console.log(JSON.stringify(model.getAllItems()))')),
        [{ id: 2, name: 'Item 2' }, { id: 7, name: 'Pens' }]);
    assert.equal(run("console.log(model.addItem('7', 'Duplicate'))").trim(), 'undefined');
    const empty = join(dir, 'empty.sqlite');
    const list = 'console.log(JSON.stringify(model.getAllItems()))';
    assert.deepEqual(JSON.parse(run(list, 'empty', empty)), []);
    assert.deepEqual(JSON.parse(run(list, 'demo', empty)), []);
    assert.equal(JSON.parse(run(list, 'empty')).length, 2);
});

for (const entry of ['app.js', 'index.js']) {
    test(`${entry} serves the item API`, { timeout: 10000 }, async t => {
        const server = spawn(process.execPath, [join(__dirname, '..', entry)], {
            env: { ...process.env, PORT: '0', ITEM_DB: '', ITEM_SEED: 'demo' },
            stdio: ['ignore', 'pipe', 'inherit']
        });
        const closed = once(server, 'close');
        t.after(async () => {
            server.kill();
            await closed;
        });

        const lines = createInterface({ input: server.stdout });
        const [message] = await Promise.race([
            once(lines, 'line'),
            closed.then(() => { throw new Error('API exited before starting'); })
        ]);
        const port = message.match(/port (\d+)$/)[1];

        async function request(path, method = 'GET', body, status = 200) {
            const response = await fetch(`http://127.0.0.1:${port}${path}`, {
                method,
                headers: body ? { 'content-type': 'application/json' } : {},
                body: body && JSON.stringify(body),
                signal: AbortSignal.timeout(3000)
            });
            assert.equal(response.status, status);
            if (status === 204) return response.text();
            return response.json();
        }

        const dashboard = await fetch(`http://127.0.0.1:${port}/dashboard/`)
        assert.equal(dashboard.status, 200);
        const dashboardHtml = await dashboard.text();
        assert.match(dashboardHtml, /id="search-form"/);
        assert.match(dashboardHtml, /id="next" disabled/);
        assert.match(dashboardHtml, /id="snapshot-download"/);
        assert.match(dashboardHtml, /id="snapshot-file"/);
        assert.match(dashboardHtml, /id="merge-snapshot" hidden disabled/);
        assert.match(dashboardHtml, /id="create-form"/);
        assert.match(dashboardHtml, /id="bulk-items"/);
        assert.match(dashboardHtml, /<dialog id="rename-dialog"/);
        const snapshotModule = await fetch(`http://127.0.0.1:${port}/dashboard/snapshot.mjs`);
        assert.equal(snapshotModule.status, 200);
        assert.match(dashboardHtml, /<option value="-name">/);
        assert.deepEqual((await request('/api/v1/items?sort=-name&limit=1')).items,
            [{ id: 2, name: 'Item 2' }]);
        assert.match(dashboardHtml, /<h1>Inventory<\/h1>/);
        const script = await fetch(`http://127.0.0.1:${port}/dashboard/dashboard.js`)
        assert.equal(script.status, 200);
        assert.match(await script.text(), /\/api\/v1\/items/);
        const bookingPage = await fetch(`http://127.0.0.1:${port}/bookings/`);
        assert.equal(bookingPage.status, 200);
        const bookingHtml = await bookingPage.text();
        assert.match(bookingHtml, /id="booking-form"/);
        assert.match(bookingHtml, /id="booking-file"/);
        assert.match(bookingHtml, /id="save-bookings"/);
        const bookingScript = await fetch(`http://127.0.0.1:${port}/bookings/booking.js`);
        assert.equal(bookingScript.status, 200);
        assert.match(await bookingScript.text(), /\/api\/v1\/bookings\/report/);
        const bookingReport = '/api/v1/bookings/report';
        const bookings = [
            { id: 'first', start: '2026-09-10T09:00Z', end: '2026-09-10T10:00Z' },
            { id: 'second', start: '2026-09-10T09:30Z', end: '2026-09-10T10:30Z' }
        ];
        const bookingExport = '/api/v1/bookings/export';
        assert.deepEqual(await request(bookingExport, 'POST', {
            bookings: [bookings[1], { ...bookings[0], start: '2026-09-10T10:00+01:00' }]
        }), bookings);
        assert.match((await request(bookingExport, 'POST', { bookings: [bookings[0], bookings[0]] }, 400)).error, /Duplicate/);
        assert.deepEqual((await request(bookingReport, 'POST', { bookings })).conflicts, [
            { ids: ['first', 'second'], resource: null, start: '2026-09-10T09:30Z',
                end: '2026-09-10T10:00Z', minutes: 30 }
        ]);
        assert.deepEqual(await request(bookingReport, 'POST', {
            bookings, from: '2026-09-10T09:00Z', until: '2026-09-10T11:00Z'
        }), { open: [{ start: '2026-09-10T10:30Z', end: '2026-09-10T11:00Z' }] });
        assert.match((await request(bookingReport, 'POST', { bookings, from: '2026-09-10T09:00Z' }, 400)).error, /bounds/);
        assert.match((await request(bookingReport, 'POST', { bookings: [null] }, 400)).error, /Booking 1/);
        const namedBookings = bookings.map((booking, index) => ({ ...booking, resource: index ? 'Desk' : 'Studio' }));
        const window = { from: '2026-09-10T09:00Z', until: '2026-09-10T11:00Z' };
        assert.deepEqual(await request(bookingReport, 'POST', {
            bookings: namedBookings, ...window, resource: 'Studio', minMinutes: 40, bufferMinutes: 15
        }), { open: [{ start: '2026-09-10T10:15Z', end: '2026-09-10T11:00Z' }] });
        assert.deepEqual(await request(bookingReport, 'POST', {
            bookings, ...window, slotMinutes: 15
        }), { slots: [
            { start: '2026-09-10T10:30Z', end: '2026-09-10T10:45Z' },
            { start: '2026-09-10T10:45Z', end: '2026-09-10T11:00Z' }
        ] });
        assert.match((await request(bookingReport, 'POST', { bookings, ...window, minMinutes: 10, slotMinutes: 15 }, 400)).error, /Choose/);
        assert.deepEqual(await request(bookingReport, 'POST', { bookings, ...window, utilization: true }),
            { utilization: { windowMinutes: 120, openMinutes: 30, occupiedMinutes: 90 } });
        assert.deepEqual(await request(bookingReport, 'POST', {
            bookings: namedBookings, ...window, utilization: true, byResource: true
        }), { resources: [
            { resource: 'Studio', windowMinutes: 120, openMinutes: 60, occupiedMinutes: 60 },
            { resource: 'Desk', windowMinutes: 120, openMinutes: 60, occupiedMinutes: 60 }
        ] });
        assert.match((await request(bookingReport, 'POST', {
            bookings, ...window, utilization: true, byResource: true, resource: 'Studio'
        }, 400)).error, /without a resource filter/);
        assert.match((await request(bookingReport, 'POST', {
            bookings, ...window, utilization: true, minMinutes: 10
        }, 400)).error, /duration filters/);
        assert.match((await request(bookingReport, 'POST', { bookings, minMinutes: 30 }, 400)).error, /require a window/);
        assert.match((await request(bookingReport, 'POST', { bookings, ...window, bufferMinutes: -1 }, 400)).error, /nonnegative/);
        assert.match((await request(bookingReport, 'POST', { bookings: Array(201).fill(null) }, 400)).error, /at most 200/);

        const converterPage = await fetch(`http://127.0.0.1:${port}/converter/`);
        assert.equal(converterPage.status, 200);
        assert.match(await converterPage.text(), /id="converter"/);
        const converterScript = await fetch(`http://127.0.0.1:${port}/converter/converter.js`);
        assert.equal(converterScript.status, 200);
        assert.match(await converterScript.text(), /\/api\/v1\/conversions\/convert/);
        const conversion = '/api/v1/conversions/convert';
        const units = await request('/api/v1/conversions/units');
        assert.deepEqual(units.temperature, ['C', 'F', 'K']);
        const targets = '/api/v1/conversions/targets';
        const paceTargets = await request(targets + '?from=min%2Fkm');
        assert.equal(paceTargets.from, 'min/km');
        assert.ok(paceTargets.targets.includes('km/h'));
        assert.ok(!paceTargets.targets.includes('kg'));
        assert.match((await request(targets + '?from=missing', 'GET', undefined, 400)).error, /Unknown unit/);
        assert.match((await request(targets + '?from=m&from=cm', 'GET', undefined, 400)).error, /one source unit/);
        assert.deepEqual(await request(conversion, 'POST', { value: 2, from: 'km', to: 'm' }),
            { value: 2, from: 'km', to: 'm', result: 2000 });
        assert.match((await request(conversion, 'POST', { value: '2', from: 'km', to: 'm' }, 400)).error, /numeric/);
        assert.match((await request(conversion, 'POST', { value: 2, from: 'km', to: 'kg' }, 400)).error, /same kind/);
        assert.equal((await request('/')).body.length, 2);
        assert.deepEqual(await request('/api/v1/inventory/readiness'), { ready: true });
        assert.deepEqual(await request('/api/v1/items?limit=1&offset=1'), {
            items: [{ id: 2, name: 'Item 2' }], total: 2, limit: 1, offset: 1
        });
        const badPage = await fetch(`http://127.0.0.1:${port}/api/v1/items?limit=1&limit=2`, {
            signal: AbortSignal.timeout(3000)
        });
        assert.equal(badPage.status, 400);
        assert.deepEqual((await request('/api/v1/items?sort=-name&limit=1')).items,
            [{ id: 2, name: 'Item 2' }]);
        assert.equal((await request('/api/v1/items?sort=name&sort=-name', 'GET', undefined, 400)).error,
            'Sort must be name or -name');
        assert.equal((await request('/api/v1/items')).items[0].id, 1);
        assert.deepEqual(await request('/api/v1/items?q=ITEM&limit=1&offset=1'), {
            items: [{ id: 2, name: 'Item 2' }], total: 2, limit: 1, offset: 1
        });
        assert.equal((await request('/api/v1/items?q=missing')).total, 0);
        assert.equal((await request('/api/v1/items?q=%20', 'GET', undefined, 400)).error,
            'Use one nonblank search term up to 120 characters');
        const created = await fetch(`http://127.0.0.1:${port}/api/v1/items`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: 'spare-kit', name: '  Spare kit  ' }),
            signal: AbortSignal.timeout(3000)
        });
        assert.equal(created.status, 201);
        assert.equal(created.headers.get('location'), '/api/v1/items/spare-kit');
        assert.deepEqual(await created.json(), { id: 'spare-kit', name: 'Spare kit' });
        assert.equal((await request('/api/v1/items', 'POST', { id: 'spare-kit', name: 'Again' }, 409)).error,
            'Item ID already exists');
        assert.equal((await request('/api/v1/items', 'POST', { id: '/broken', name: 'Bad' }, 400)).error,
            'Provide a valid id and name');
        assert.deepEqual(await request('/api/v1/items/spare-kit', 'PATCH', { name: '  Toolkit  ' }),
            { id: 'spare-kit', name: 'Toolkit' });
        assert.equal((await request('/api/v1/items/spare-kit', 'PATCH', { name: ' ' }, 400)).error,
            'Provide a valid name');
        assert.equal((await request('/')).body.find(item => item.id === 'spare-kit').name, 'Toolkit');
        assert.deepEqual((await request('/api/v1/items?q=tool')).items, [{ id: 'spare-kit', name: 'Toolkit' }]);
        assert.equal(await request('/api/v1/items/spare-kit', 'DELETE', undefined, 204), '');
        assert.equal((await request('/api/v1/items/spare-kit', 'DELETE', undefined, 404)).error, 'Item not found');
        const bulk = '/api/v1/items/bulk';
        const seed = { id: 8, name: 'Tape' };
        assert.equal((await request(bulk, 'POST', [seed, { id: 1, name: 'Existing' }], 409)).id, 1);
        assert.equal((await request(bulk, 'POST', [seed, { id: '8', name: 'Duplicate' }], 409)).id, '8');
        assert.equal((await request(bulk, 'POST', [seed, null], 400)).item, 2);
        assert.equal((await request('/api/v1/items/8', 'GET', undefined, 404)).error, 'Item not found');
        assert.deepEqual(await request(bulk, 'POST', [seed, { id: 9, name: 'Clips' }], 201),
            { items: [seed, { id: 9, name: 'Clips' }] });
        const exported = await fetch(`http://127.0.0.1:${port}/api/v1/inventory/export?limit=1`, {
            signal: AbortSignal.timeout(3000)
        });
        assert.equal(exported.status, 200);
        assert.equal(exported.headers.get('content-disposition'), 'attachment; filename="inventory.json"');
        const contents = Buffer.from(await exported.arrayBuffer());
        const digest = createHash('sha256').update(contents).digest('base64');
        assert.equal(exported.headers.get('content-digest'), `sha-256=:${digest}:`);
        assert.match(exported.headers.get('content-type'), /^application\/json/);
        assert.deepEqual(JSON.parse(contents.toString('utf8')), [
            { id: 1, name: 'Item 1' }, { id: 2, name: 'Item 2' }, seed, { id: 9, name: 'Clips' }
        ]);
        await request('/api/v1/items', 'POST', { id: 'spreadsheet', name: '=SUM("x,y")' }, 201);
        const sheet = await fetch(`http://127.0.0.1:${port}/api/v1/inventory/export.csv`, {
            signal: AbortSignal.timeout(3000)
        });
        assert.equal(sheet.status, 200);
        assert.match(sheet.headers.get('content-type'), /^text\/csv/);
        assert.equal(sheet.headers.get('content-disposition'), 'attachment; filename="inventory.csv"');
        const csv = await sheet.text();
        assert.ok(csv.startsWith('id,name\r\n"1","Item 1"\r\n'));
        assert.ok(csv.includes(`"spreadsheet","'=SUM(""x,y"")"\r\n`));
        assert.equal(sheet.headers.get('content-digest'), `sha-256=:${createHash('sha256').update(csv).digest('base64')}:`);
        await request('/api/v1/items/spreadsheet', 'DELETE', undefined, 204);
        const preview = '/api/v1/inventory/preview';
        for (const [body, status, message] of [
            ['{', 400, 'Malformed JSON body'],
            [JSON.stringify('x'.repeat(110000)), 413, 'JSON body exceeds the size limit']
        ]) {
            const response = await fetch(`http://127.0.0.1:${port}${preview}`, {
                method: 'POST', body, headers: { 'content-type': 'application/json' },
                signal: AbortSignal.timeout(3000)
            });
            assert.equal(response.status, status);
            assert.deepEqual(await response.json(), { error: message });
        }
        assert.deepEqual(await request(preview, 'POST', [{ id: 'prefix with spaces', name: ' Legacy ' }]),
            { items: 1, existing: 4, canRestore: false, alreadyRestored: false });
        assert.equal((await request(preview, 'POST', [seed, { ...seed, id: '8' }], 400)).item, 2);
        assert.equal((await request(preview, 'POST', [null], 400)).item, 1);
        assert.equal((await request('/api/v1/items')).total, 4);
        const compare = '/api/v1/inventory/compare';
        assert.deepEqual(await request(compare, 'POST', [{ id: 1, name: 'Renamed' }, { id: '2', name: 'Item 2' }, seed]), {
            equal: false, added: [{ id: '2', name: 'Item 2' }],
            removed: [{ id: 2, name: 'Item 2' }, { id: 9, name: 'Clips' }],
            changed: [{ id: 1, before: 'Item 1', after: 'Renamed' }]
        });
        assert.equal((await request(compare, 'POST', [null], 400)).item, 1);
        assert.equal((await request('/api/v1/items')).total, 4);
        const merge = '/api/v1/inventory/merge';
        const incoming = { id: 'fresh', name: 'Fresh' };
        assert.equal((await request(merge, 'POST', [incoming, { id: 1, name: 'Changed' }], 409)).id, 1);
        assert.equal((await request('/api/v1/items/fresh', 'GET', undefined, 404)).error, 'Item not found');
        assert.equal((await request(merge, 'POST', [{ id: '8', name: 'Tape' }], 409)).id, '8');
        assert.deepEqual(await request(merge, 'POST', [seed, incoming]), { added: 1, unchanged: 1 });
        assert.deepEqual(await request(merge, 'POST', [seed, incoming]), { added: 0, unchanged: 2 });
        await request('/api/v1/items/fresh', 'DELETE', undefined, 204);
        await request('/api/v1/items/8', 'DELETE', undefined, 204);
        await request('/api/v1/items/9', 'DELETE', undefined, 204);
        assert.equal((await request('/addItems', 'PUT', { id: 3 })).statuscode, 400);
        assert.equal((await request('/addItems', 'PUT', { id: 3, name: 'Third' })).statuscode, 202);
        assert.deepEqual(await request('/api/v1/items/3'), { id: 3, name: 'Third' });
        assert.deepEqual(await request('/api/v1/items/missing', 'GET', undefined, 404), { error: 'Item not found' });
        assert.equal((await request('/addItems', 'PUT', { id: '3', name: 'Duplicate' })).statuscode, 401);
        const removed = await request('/deleteItem/3', 'DELETE');
        assert.equal(removed.statuscode, 204);
        assert.deepEqual(removed.body.map(item => item.id), [1, 2]);
        assert.equal((await request('/deleteItem/3', 'DELETE')).statuscode, 404);
        assert.equal((await request('/deleteItem/1', 'DELETE')).statuscode, 204);
        assert.equal((await request('/deleteItem/2', 'DELETE')).statuscode, 204);
        assert.equal((await request('/deleteItem/2', 'DELETE')).statuscode, 404);
        const snapshot = [{ id: 'legacy item', name: '  Keep spacing  ' }, { id: 42, name: 'Other' }];
        const restore = '/api/v1/inventory/restore';
        assert.equal((await request(restore, 'POST', [snapshot[0], null], 400)).item, 2);
        assert.equal((await request('/api/v1/items')).total, 0);
        assert.deepEqual(await request(preview, 'POST', snapshot), { items: 2, existing: 0, canRestore: true, alreadyRestored: false });
        assert.deepEqual(await request(restore, 'POST', snapshot), { restored: 2 });
        assert.deepEqual(await request('/api/v1/inventory/export'), snapshot);
        assert.deepEqual(await request(restore, 'POST', snapshot), { restored: 2 });
        assert.deepEqual(await request(preview, 'POST', snapshot),
            { items: 2, existing: 2, canRestore: true, alreadyRestored: true });
        assert.equal((await request(preview, 'POST', snapshot.slice().reverse())).canRestore, false);
        assert.equal((await request(restore, 'POST', snapshot.slice().reverse(), 409)).error,
            'Restore requires an empty inventory');
        assert.deepEqual(await request('/api/v1/inventory/export'), snapshot);
    });
}
