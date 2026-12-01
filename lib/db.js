'use strict';
// Prosty magazyn danych w pliku JSON. Zapis atomowy (plik tymczasowy + rename).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EMPTY = () => ({ users: [], sessions: [], offers: [], needs: [], exchanges: [] });

class DB {
  constructor(file) {
    this.file = file;
    this.data = EMPTY();
    if (file && fs.existsSync(file)) {
      this.data = Object.assign(EMPTY(), JSON.parse(fs.readFileSync(file, 'utf8')));
    }
  }

  save() {
    if (!this.file) return; // tryb w pamięci (testy)
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  static id() {
    return crypto.randomUUID();
  }

  isEmpty() {
    return this.data.users.length === 0;
  }
}

module.exports = DB;
