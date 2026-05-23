const express = require('express');
const itemRoutes = require('./routes/itemRoutes');
const inventoryRoutes = require('./routes/inventory');

const app = express();
app.use(express.json());
app.use('/', itemRoutes);
app.use('/api/v1/items', require('./routes/v1Items'));
app.use('/api/v1/inventory', inventoryRoutes);

function start() {
    const server = app.listen(process.env.PORT ?? 3000, () => {
        console.log(`App listening on port ${server.address().port}`);
    });
}

if (require.main === module) start();

module.exports = { start };
