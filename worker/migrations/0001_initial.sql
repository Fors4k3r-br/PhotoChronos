PRAGMA foreign_keys = ON;

-- Esquema-base compatível com o D1 inicial já criado no Dashboard.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  edition TEXT NOT NULL DEFAULT 'free' CHECK (edition IN ('free', 'pro')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS daily_quotas (
  user_id TEXT NOT NULL,
  quota_date TEXT NOT NULL,
  used_photos INTEGER NOT NULL DEFAULT 0 CHECK (used_photos >= 0),
  bonus_photos INTEGER NOT NULL DEFAULT 0 CHECK (bonus_photos >= 0),
  reward_count INTEGER NOT NULL DEFAULT 0 CHECK (reward_count >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, quota_date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
