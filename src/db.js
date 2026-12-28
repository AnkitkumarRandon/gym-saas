'use strict';
// SQLite storage using Node's built-in driver (node:sqlite, Node 22.13+). One file: data/gym.db.

const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS gyms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  city TEXT,
  owner_name TEXT NOT NULL,
  owner_phone TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  reminder_days INTEGER NOT NULL DEFAULT 3,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  months INTEGER NOT NULL,
  price INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  photo TEXT,
  join_date TEXT NOT NULL,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  plan_months INTEGER NOT NULL,
  fee INTEGER NOT NULL DEFAULT 0,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  paused_on TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS members_gym ON members(gym_id, end_date);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL,
  months INTEGER NOT NULL,
  paid_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (member_id, day)
);

CREATE TABLE IF NOT EXISTS pauses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  paused_on TEXT NOT NULL,
  resumed_on TEXT,
  days_added INTEGER
);

-- One row per (member, end date) so a member is reminded once per membership period.
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  end_date TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (member_id, end_date)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  to_phone TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  provider_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS messages_gym ON messages(gym_id, id);

-- Join poster: each gym's public sign-up link (/join/<code>). A new code turns the old poster off.
CREATE TABLE IF NOT EXISTS join_links (
  gym_id INTEGER PRIMARY KEY REFERENCES gyms(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- People who filled the join form. They become members only when the owner approves them.
CREATE TABLE IF NOT EXISTS join_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (gym_id, phone)
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

const DEFAULT_PLANS = [
  { name: 'Monthly', months: 1, price: 800 },
  { name: 'Quarterly', months: 3, price: 2200 },
  { name: 'Half-yearly', months: 6, price: 4000 },
  { name: 'Yearly', months: 12, price: 7000 },
];

// Schema changes after the first release. Each runs once, in order; the number done is kept in meta.schema_version.
const MIGRATIONS = [
  (db) => {
    db.exec(`
      ALTER TABLE gyms ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE gyms ADD COLUMN lang TEXT NOT NULL DEFAULT 'en';
      ALTER TABLE gyms ADD COLUMN address TEXT;
      ALTER TABLE gyms ADD COLUMN last_login_at TEXT;
      CREATE TABLE IF NOT EXISTS password_resets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  },
  (db) => {
    db.exec(`
      ALTER TABLE gyms ADD COLUMN trial_ends_at TEXT;
      ALTER TABLE gyms ADD COLUMN paid_until TEXT;
      ALTER TABLE gyms ADD COLUMN sub_id TEXT;
      ALTER TABLE gyms ADD COLUMN sub_status TEXT;
      CREATE INDEX IF NOT EXISTS gyms_sub ON gyms(sub_id);
      CREATE TABLE IF NOT EXISTS billing_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gym_id INTEGER REFERENCES gyms(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        subscription_id TEXT,
        status TEXT,
        amount REAL,
        payment_id TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      );
    `);
  },
  (db) => {
    // Platform admins: separate from gym owners, no gym of their own.
    db.exec(`
      CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT,
        session_version INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS admin_setup (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL
      );
    `);
  },
  (db) => {
    // No longer used: per-gym Cashfree member autopay (Dec 2026), replaced by the UPI ID in migration 5.
    db.exec(`
      ALTER TABLE gyms ADD COLUMN cf_app_id TEXT;
      ALTER TABLE gyms ADD COLUMN cf_secret_enc TEXT;
      ALTER TABLE gyms ADD COLUMN cf_env TEXT NOT NULL DEFAULT 'sandbox';
      ALTER TABLE gyms ADD COLUMN member_pay_on INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS member_subs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
        member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
        sub_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'INITIALIZED',
        amount INTEGER NOT NULL,
        months INTEGER NOT NULL,
        first_charge TEXT NOT NULL,
        link_token TEXT NOT NULL UNIQUE,
        session_id TEXT,
        fail_reason TEXT,
        failed_on TEXT,
        last_paid_on TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS member_subs_member ON member_subs(member_id);
      CREATE TABLE IF NOT EXISTS member_pay_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
        member_sub_id INTEGER REFERENCES member_subs(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        payment_id TEXT,
        status TEXT,
        amount REAL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS member_pay_paid ON member_pay_events(payment_id) WHERE type = 'PAID';
    `);
  },
  (db) => {
    // Member fees by UPI straight to the gym (replaces the per-gym Cashfree autopay above; its columns and
    // tables stay so existing databases upgrade cleanly, but nothing uses them any more).
    db.exec(`
      ALTER TABLE gyms ADD COLUMN upi_id TEXT;
      ALTER TABLE members ADD COLUMN pay_token TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS members_pay_token ON members(pay_token);
    `);
  },
  (db) => {
    // One-time Cashfree payments by gym owners (one row per checkout started).
    db.exec(`
      CREATE TABLE IF NOT EXISTS billing_orders (
        order_id TEXT PRIMARY KEY,
        gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
        months INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        payment_id TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
        paid_at TEXT
      );
      CREATE INDEX IF NOT EXISTS billing_orders_gym ON billing_orders(gym_id);
    `);
  },
];

function migrate(db) {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
  let done = row ? Number(row.value) : 0;
  while (done < MIGRATIONS.length) {
    tx(db, () => {
      MIGRATIONS[done](db);
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(String(done + 1));
    });
    done += 1;
  }
}

function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  // WAL with synchronous=NORMAL: safe against corruption, and each save no longer waits for a full disk flush
  // (about 7x more writes per second in a load test).
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Run fn inside a transaction. */
function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

module.exports = { openDb, tx, getMeta, setMeta, DEFAULT_PLANS };
