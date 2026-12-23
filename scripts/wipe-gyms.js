'use strict';
// Delete EVERY gym and everything in it (owner logins, members, plans, payments, check-ins, messages,
// reminders, billing records) and move member photos aside. Admin accounts are kept.
// A full copy of the database is saved first, so this can be undone by hand.
//
//   npm run wipe-gyms              shows what would be deleted, changes nothing
//   npm run wipe-gyms -- --yes     backs up, then deletes

const fs = require('node:fs');
const path = require('node:path');

try { process.loadEnvFile(); } catch { /* no .env */ }

const { openDb, tx } = require('../src/db');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const dbFile = path.join(dataDir, 'gym.db');
if (!fs.existsSync(dbFile)) {
  console.error(`No database at ${dbFile}. Is DATA_DIR right?`);
  process.exit(1);
}
const db = openDb(dbFile);
const count = (table) => db.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c;
const gyms = db.prepare('SELECT id, name, email FROM gyms ORDER BY id').all();
console.log(`Database: ${dbFile}`);
console.log(`Gyms: ${gyms.length}${gyms.length ? ` (${gyms.map((g) => `${g.name} <${g.email}>`).join(', ')})` : ''}`);
console.log(`Members: ${count('members')}, payments: ${count('payments')}, check-ins: ${count('checkins')}, messages: ${count('messages')}`);

if (!process.argv.includes('--yes')) {
  console.log('\nNothing was changed. To delete all of this, run: npm run wipe-gyms -- --yes');
  db.close();
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupDir = path.join(dataDir, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, `before-wipe-${stamp}.db`);
db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`\nBackup saved: ${backup}`);

tx(db, () => {
  // Rows that point at gyms without ON DELETE CASCADE go first.
  db.exec('DELETE FROM billing_events');
  db.exec('DELETE FROM gyms'); // cascades to plans, members, payments, check-ins, pauses, reminders, messages, password resets
  db.exec("DELETE FROM sqlite_sequence WHERE name IN ('gyms', 'members', 'plans', 'payments', 'checkins', 'messages')");
});

const photos = path.join(dataDir, 'photos');
if (fs.existsSync(photos)) {
  const moved = path.join(backupDir, `photos-before-wipe-${stamp}`);
  fs.renameSync(photos, moved);
  console.log(`Member photos moved to: ${moved}`);
}
console.log(`Done. Gyms left: ${count('gyms')}, members left: ${count('members')}. Admin accounts were kept.`);
db.close();
