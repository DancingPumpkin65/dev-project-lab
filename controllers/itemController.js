const itemModel = require('../models/itemModel');

function respond(res, statuscode, message) {
    return res.json({ statuscode, message, body: itemModel.getAllItems() });
}

function getItems(req, res) {
    return respond(res, 201, 'successful');
}

function addItem(req, res) {
    const { id, name } = req.body ?? {};
    if (!(typeof id === 'string' && id.trim() || Number.isFinite(id)) ||
        typeof name !== 'string' || !name.trim()) {
        return respond(res, 400, 'id and name are required');
    }
    if (itemModel.itemExists(id)) return respond(res, 401, 'used id');
    itemModel.addItem(id, name);
    return respond(res, 202, 'successfully created');
}

function deleteItem(req, res) {
    if (!itemModel.deleteItem(req.params.id)) return respond(res, 404, 'id not found');
    return respond(res, 204, 'successfully deleted');
}

module.exports = { getItems, addItem, deleteItem };
