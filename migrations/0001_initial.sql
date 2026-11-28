-- Cloudflare D1 schema for Markdown Resume (multi-user authenticated workspace)
-- Every table is tenant-isolated by `user_id` (normalized lowercase Cloudflare Access email).

CREATE TABLE IF NOT EXISTS resumes (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  markdown TEXT NOT NULL,
  css TEXT NOT NULL,
  styles_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_resumes_user_active_updated
  ON resumes (user_id, deleted_at, updated_at DESC);

CREATE TABLE IF NOT EXISTS resume_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  resume_id TEXT NOT NULL,
  name TEXT NOT NULL,
  markdown TEXT NOT NULL,
  css TEXT NOT NULL,
  styles_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id, resume_id) REFERENCES resumes(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_resume_versions_user_resume_created
  ON resume_versions (user_id, resume_id, id DESC);

CREATE TABLE IF NOT EXISTS images (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_images_user_created
  ON images (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
