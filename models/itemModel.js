const { createStore } = require('./itemStore');

const store = createStore([
    { id: 1, name: 'Item 1' },
    { id: 2, name: 'Item 2' }
], process.env.ITEM_DB);

const getAllItems = () => store.read();
const find = (items, id) => items.find(item => item.id == id);
const findItem = id => find(getAllItems(), id);

const addItems = entries => store.change(items => {
    const pending = [];
    for (const { id, name } of entries) {
        if (find(items, id) || find(pending, id)) return { conflict: id };
        pending.push({ id, name });
    }
    items.push(...pending);
    return { items: pending };
});

const addItem = (id, name) => addItems([{ id, name }]).items?.[0];

const deleteItem = id => store.change(items => {
    const index = items.findIndex(item => item.id == id);
    if (index === -1) return false;
    items.splice(index, 1);
    return true;
});

const renameItem = (id, name) => store.change(items => {
    const item = find(items, id);
    if (item) item.name = name;
    return item;
});

module.exports = { getAllItems, findItem, addItem, addItems, deleteItem, renameItem };
