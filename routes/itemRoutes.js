const express = require('express');
const itemController = require('../controllers/itemController');

const router = express.Router();
router.get('/', itemController.getItems);
router.put('/addItems', itemController.addItem);
router.delete('/deleteItem/:id', itemController.deleteItem);

module.exports = router;
