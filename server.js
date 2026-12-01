'use strict';
const http = require('http');
const path = require('path');
const { createApp } = require('./lib/app');
const { seed } = require('./lib/seed');

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'db.json');

const { handler, db } = createApp({ dbFile: DB_FILE });

if (db.isEmpty() && process.env.SEED !== '0') {
  const demo = process.env.DEMO !== '0';
  seed(db, { demo });
  console.log('Załadowano listę sponsorów' + (demo ? ' i konta demo (hasło: demo1234).' : '.'));
}

http.createServer(handler).listen(PORT, () => {
  console.log(`Klubowa Sieć Biznesu działa na http://localhost:${PORT}`);
});
