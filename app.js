const express = require('express');
const itemRoutes = require('./routes/itemRoutes');

const app = express();
app.use(express.json());
app.use('/', itemRoutes);

function start() {
    const server = app.listen(process.env.PORT ?? 3000, () => {
        console.log(`App listening on port ${server.address().port}`);
    });
}

if (require.main === module) start();

module.exports = { start };
