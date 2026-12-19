'use strict';
// Daily database backup: a consistent copy of the SQLite file in DATA_DIR/backups, newest 14 kept.
// Photos are plain files in DATA_DIR/photos; copy the whole DATA_DIR off the server for a full backup.

const fs = require('node:fs');
const path = require('node:path');

function backupDb(db, dataDir, day, { keep = 14 } = {}) {
  const dir = path.join(dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `gym-${day}.db`);
  if (fs.existsSync(file)) return file;
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = fs.readdirSync(dir).filter((f) => /^gym-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

module.exports = { backupDb };
