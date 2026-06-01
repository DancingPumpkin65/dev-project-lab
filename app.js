const express = require('express');
const itemRoutes = require('./routes/itemRoutes');
const itemModel = require('./models/itemModel');

const app = express();
app.use(express.json());
app.use('/', itemRoutes);
app.use('/api/v1/items', require('./routes/v1Items'));
app.get('/api/v1/inventory/export', (req, res) => {
    const items = itemModel.getAllItems();
    res.attachment('inventory.json').json(items);
});

function start() {
    const server = app.listen(process.env.PORT ?? 3000, () => {
        console.log(`App listening on port ${server.address().port}`);
    });
}

if (require.main === module) start();

module.exports = { start };
