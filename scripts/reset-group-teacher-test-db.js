// Sun'iy sinov bazasi (haqiqiy elite.db ga hech qachon tegmaydi)
const path = require('path');
const { createSyntheticDb } = require('./synthetic-db');
createSyntheticDb(path.join(__dirname, '..', 'data', 'backups', '_group-teacher-test.db'));
