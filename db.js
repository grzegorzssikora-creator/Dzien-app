// Warstwa bazy danych – wbudowany SQLite (node:sqlite, Node >= 22.5)
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CLUBS = {
  ruch: { id: 'ruch', name: 'Ruch Chorzów', city: 'Chorzów' },
  wisla: { id: 'wisla', name: 'Wisła Kraków', city: 'Kraków' },
};

const CATEGORIES = [
  'Druk i reklama',
  'IT i strony www',
  'Gastronomia',
  'Transport i logistyka',
  'Budownictwo i remonty',
  'Motoryzacja',
  'Księgowość i prawo',
  'Zdrowie i uroda',
  'Sport i rekreacja',
  'Handel',
  'Marketing i media',
  'Inne',
];

function openDb(file) {
  const dbFile = file || process.env.DB_FILE || path.join(__dirname, 'data', 'app.db');
  if (dbFile !== ':memory:') fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('business','fan')),
      club TEXT NOT NULL CHECK (club IN ('ruch','wisla')),
      fan_code TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS businesses (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      company TEXT NOT NULL,
      industry TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      sponsor_level TEXT NOT NULL DEFAULT 'Partner'
    );
    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      for_fans INTEGER NOT NULL DEFAULT 1,
      fan_discount TEXT NOT NULL DEFAULT '',
      for_business INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS needs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      need_id INTEGER REFERENCES needs(id) ON DELETE SET NULL,
      wanted_offer_id INTEGER REFERENCES offers(id) ON DELETE SET NULL,
      offered_offer_id INTEGER REFERENCES offers(id) ON DELETE SET NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','done')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
  `);
  return db;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

function newFanCode(club) {
  const prefix = club === 'ruch' ? 'RCH' : 'WKR';
  return `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

module.exports = { openDb, hashPassword, verifyPassword, newFanCode, CLUBS, CATEGORIES };
