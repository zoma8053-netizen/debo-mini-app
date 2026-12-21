const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'debo.sqlite');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    tg_id TEXT PRIMARY KEY,
    first_name TEXT NOT NULL DEFAULT 'عضو Debo',
    username TEXT DEFAULT '',
    balance REAL NOT NULL DEFAULT 0.1254,
    rate_per_hour REAL NOT NULL DEFAULT 24.3,
    hash_rate REAL NOT NULL DEFAULT 12.5,
    level INTEGER NOT NULL DEFAULT 1,
    last_tick_at INTEGER NOT NULL,
    invited_count INTEGER NOT NULL DEFAULT 0,
    daily_claimed INTEGER NOT NULL DEFAULT 0,
    completed_tasks TEXT NOT NULL DEFAULT '[]',
    wallet_address TEXT NOT NULL DEFAULT '',
    wallet_app_name TEXT NOT NULL DEFAULT '',
    wallet_verified INTEGER NOT NULL DEFAULT 0,
    wallet_verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ton_proof_challenges (
    nonce TEXT PRIMARY KEY,
    tg_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tg_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount REAL NOT NULL,
    meta TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

function runInTransaction(fn) {
  db.exec('BEGIN TRANSACTION');
  try {
    const res = fn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

function serializeUser(row) {
  let completedTasks = [];
  try {
    completedTasks = JSON.parse(row.completed_tasks || '[]');
  } catch {
    completedTasks = [];
  }

  return {
    id: row.tg_id,
    firstName: row.first_name,
    username: row.username,
    balance: Number(Number(row.balance || 0).toFixed(4)),
    ratePerHour: Number(row.rate_per_hour || 24.3),
    hashRate: Number(row.hash_rate || 12.5),
    level: Number(row.level || 1),
    paused: false,
    invitedCount: Number(row.invited_count || 0),
    dailyClaimed: Boolean(row.daily_claimed),
    completedTasks,
    walletAddress: row.wallet_address || '',
    walletAppName: row.wallet_app_name || '',
    walletConnected: Boolean(row.wallet_verified && row.wallet_address),
    walletVerified: Boolean(row.wallet_verified),
    walletVerifiedAt: row.wallet_verified_at || null
  };
}

function getOrCreateUser(tgUser) {
  const tgId = tgUser?.id ? String(tgUser.id) : 'guest';
  const now = Date.now();

  let row = db.prepare('SELECT * FROM users WHERE tg_id = ?').get(tgId);
  if (!row) {
    db.prepare(`
      INSERT INTO users (tg_id, first_name, username, last_tick_at)
      VALUES (?, ?, ?, ?)
    `).run(
      tgId,
      tgUser?.first_name || 'عضو Debo',
      tgUser?.username || '',
      now
    );
    row = db.prepare('SELECT * FROM users WHERE tg_id = ?').get(tgId);
  }

  const elapsedSec = Math.max(0, Math.min(86400, (now - Number(row.last_tick_at || now)) / 1000));
  if (elapsedSec > 0) {
    const earned = Number(((Number(row.rate_per_hour || 24.3) / 3600) * elapsedSec).toFixed(6));
    runInTransaction(() => {
      db.prepare(`
        UPDATE users
        SET balance = ROUND(balance + ?, 6),
            last_tick_at = ?,
            first_name = CASE WHEN ? != '' THEN ? ELSE first_name END,
            username = CASE WHEN ? != '' THEN ? ELSE username END
        WHERE tg_id = ?
      `).run(
        earned,
        now,
        tgUser?.first_name || '',
        tgUser?.first_name || '',
        tgUser?.username || '',
        tgUser?.username || '',
        tgId
      );
    });
  }

  const updated = db.prepare('SELECT * FROM users WHERE tg_id = ?').get(tgId);
  return serializeUser(updated);
}

function recordLedger(tgId, kind, amount, meta = {}) {
  db.prepare(`
    INSERT INTO ledger (tg_id, kind, amount, meta)
    VALUES (?, ?, ?, ?)
  `).run(String(tgId), String(kind), Number(amount || 0), JSON.stringify(meta));
}

const dbCompat = {
  prepare(sql) {
    return db.prepare(sql);
  },
  transaction(fn) {
    return (...args) => runInTransaction(() => fn(...args));
  }
};

module.exports = {
  db: dbCompat,
  getOrCreateUser,
  serializeUser,
  recordLedger
};
