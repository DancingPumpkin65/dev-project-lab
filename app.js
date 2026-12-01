const express = require('express');
const { join } = require('node:path');
const itemRoutes = require('./routes/itemRoutes');
const inventoryRoutes = require('./routes/inventory');

const app = express();
app.use(express.json());
app.use('/converter', express.static(join(__dirname, 'projects', 'unit-converter-web')));
app.use('/bookings', express.static(join(__dirname, 'projects', 'booking-web')));
app.use('/dashboard', express.static(join(__dirname, 'projects', 'inventory-dashboard')));
app.use('/', itemRoutes);
app.use('/api/v1/items', require('./routes/v1Items'));
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/bookings', require('./routes/bookings'));
app.use('/api/v1/conversions', require('./routes/conversions'));

app.use('/api/v1', (error, req, res, next) => {
    const messages = {
        'entity.parse.failed': 'Malformed JSON body',
        'entity.too.large': 'JSON body exceeds the size limit',
        'encoding.unsupported': 'Unsupported body encoding',
        'charset.unsupported': 'Unsupported body character set'
    };
    if (res.headersSent || !Object.hasOwn(messages, error.type)) return next(error);
    return res.status(error.status).json({ error: messages[error.type] });
});

function start() {
    const server = app.listen(process.env.PORT ?? 3000, () => {
        console.log(`App listening on port ${server.address().port}`);
    });
}

if (require.main === module) start();

module.exports = { start };
