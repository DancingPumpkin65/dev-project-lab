const { createStore } = require('./itemStore');

const seedMode = process.env.ITEM_SEED ?? 'demo';
if (seedMode !== 'demo' && seedMode !== 'empty') throw new Error('ITEM_SEED must be demo or empty');
const store = createStore(seedMode === 'empty' ? [] : [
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

const sameItems = (items, entries) => items.length === entries.length &&
    items.every((item, index) => item.id === entries[index].id && item.name === entries[index].name);

const previewRestore = entries => {
    const items = getAllItems();
    const alreadyRestored = items.length > 0 && sameItems(items, entries);
    return { items: entries.length, existing: items.length, canRestore: !items.length || alreadyRestored, alreadyRestored };
};

const restoreItems = entries => store.change(items => {
    if (items.length) return sameItems(items, entries) ? undefined : false;
    for (const entry of entries) items.push({ ...entry });
    return true;
});

const mergeItems = entries => store.change(items => {
    const added = [];
    let unchanged = 0;
    for (const entry of entries) {
        const existing = find(items, entry.id);
        if (!existing) {
            added.push({ ...entry });
        } else if (existing.id === entry.id && existing.name === entry.name) {
            unchanged++;
        } else {
            return { conflict: entry.id };
        }
    }
    for (const entry of added) items.push(entry);
    return { added: added.length, unchanged };
});

module.exports = { getAllItems, findItem, addItem, addItems, deleteItem, renameItem, previewRestore, restoreItems, mergeItems };
