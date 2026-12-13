const express = require('express');
const { protect } = require('../middleware/auth');
const rateLimit = require('../middleware/assistantRateLimit');
const { chat, confirm } = require('../controllers/assistantController');

const router = express.Router();
router.use(protect);

router.post('/chat', rateLimit, chat);
router.post('/confirm', confirm);

module.exports = router;
