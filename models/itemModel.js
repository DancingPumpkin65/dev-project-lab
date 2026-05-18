// models/itemModel.js

let items = [
    { id: 1, name: 'Item 1' },
    { id: 2, name: 'Item 2' }
];

const getAllItems = () => items;

const addItem = (id, name) => {
    const item = { id, name };
    items.push(item);
    return item;
};

const deleteItem = (id) => {
    const index = items.findIndex(item => item.id == id);
    if (index !== -1) {
        items.splice(index, 1);
        return true;
    }
    return false;
};

const findItem = (id) => items.find(item => item.id == id);
const itemExists = (id) => findItem(id) !== undefined;

module.exports = {
    getAllItems,
    findItem,
    addItem,
    deleteItem,
    itemExists
};
