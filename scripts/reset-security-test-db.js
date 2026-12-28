// Xavfsizlik sinovlari uchun faqat sun'iy baza (haqiqiy elite.db ga tegmaydi)
const path = require('path');
const { createSyntheticDb } = require('./synthetic-db');
createSyntheticDb(path.join(__dirname, '..', 'data', 'backups', '_security-test.db'));
