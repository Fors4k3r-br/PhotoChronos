PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  edition TEXT NOT NULL DEFAULT 'free' CHECK (edition IN ('free', 'pro')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

CREATE TABLE IF NOT EXISTS daily_quotas (
  user_id TEXT NOT NULL,
  quota_date TEXT NOT NULL,
  used_photos INTEGER NOT NULL DEFAULT 0 CHECK (used_photos >= 0),
  bonus_photos INTEGER NOT NULL DEFAULT 0 CHECK (bonus_photos >= 0),
  reward_count INTEGER NOT NULL DEFAULT 0 CHECK (reward_count >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, quota_date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS usage_events (
  operation_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  quota_date TEXT NOT NULL,
  photo_count INTEGER NOT NULL CHECK (photo_count > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_usage_events_user_date ON usage_events(user_id, quota_date);

CREATE TABLE IF NOT EXISTS reward_events (
  transaction_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  quota_date TEXT NOT NULL,
  bonus_photos INTEGER NOT NULL DEFAULT 10 CHECK (bonus_photos = 10),
  ad_unit TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'admob_ssv',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_reward_events_user_date ON reward_events(user_id, quota_date);
