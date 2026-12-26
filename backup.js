'use strict';
// A database snapshot plus exactly the immutable uploads it references.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const source = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!process.argv[2]) throw new Error('Usage: node backup.js NEW_DIRECTORY');
const target = path.resolve(process.argv[2]);
if (fs.existsSync(target)) throw new Error('Choose a new backup directory');
const temp = fs.mkdtempSync(target + '.partial-');
const snapshot = path.join(temp, 'app.db');
const db = new DatabaseSync(path.join(source, 'app.db'), { readOnly: true });
try {
  db.prepare('VACUUM INTO ?').run(snapshot);
} finally { db.close(); }

const copy = new DatabaseSync(snapshot, { readOnly: true });
try {
  fs.mkdirSync(path.join(temp, 'uploads'));
  for (const { id } of copy.prepare('SELECT id FROM files').all()) {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Unexpected upload ID');
    // If a concurrent delete wins, fail visibly instead of publishing a broken backup.
    fs.copyFileSync(path.join(source, 'uploads', id), path.join(temp, 'uploads', id));
  }
  fs.copyFileSync(path.join(source, 'slogans.txt'), path.join(temp, 'slogans.txt'));
} finally { copy.close(); }
fs.renameSync(temp, target);
console.log('Backup complete:', target);
