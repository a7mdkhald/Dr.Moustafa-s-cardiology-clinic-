-- Clinic database: initial schema (Cloudflare D1 / SQLite).
-- Conventions:
--   * ids are UUID text; timestamps are ISO-8601 UTC text; dates are YYYY-MM-DD.
--   * clinical rows are never hard-deleted: deleted_at marks them as removed.
--   * every write through the API is recorded in audit_log.

-- ---------- staff ----------
CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('doctor', 'reception')),
  password_hash TEXT NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE login_failures (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  username  TEXT NOT NULL COLLATE NOCASE,
  at        TEXT NOT NULL
);
CREATE INDEX idx_login_failures ON login_failures(username, at);

-- ---------- patients ----------
CREATE TABLE patients (
  id                    TEXT PRIMARY KEY,
  file_no               INTEGER NOT NULL UNIQUE,
  full_name             TEXT NOT NULL,
  name_search           TEXT NOT NULL,          -- normalized Arabic/English for search
  phone                 TEXT,
  phone2                TEXT,
  sex                   TEXT CHECK (sex IN ('M', 'F')),
  birth_date            TEXT,                   -- YYYY-MM-DD
  birth_date_estimated  INTEGER NOT NULL DEFAULT 0, -- 1 when derived from a stated age
  address               TEXT,
  allergies             TEXT,
  notes                 TEXT,
  created_by            TEXT REFERENCES users(id),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  deleted_at            TEXT
);
CREATE INDEX idx_patients_name  ON patients(name_search);
CREATE INDEX idx_patients_phone ON patients(phone);
CREATE INDEX idx_patients_updated ON patients(updated_at);

-- Long-term problem list (AF, hypertension, cirrhosis…)
CREATE TABLE problems (
  id          TEXT PRIMARY KEY,
  patient_id  TEXT NOT NULL REFERENCES patients(id),
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved')),
  noted_on    TEXT,
  created_by  TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_problems_patient ON problems(patient_id);

-- ---------- visits ----------
CREATE TABLE visits (
  id           TEXT PRIMARY KEY,
  patient_id   TEXT NOT NULL REFERENCES patients(id),
  visit_date   TEXT NOT NULL,
  visit_type   TEXT NOT NULL DEFAULT 'follow_up' CHECK (visit_type IN ('new', 'follow_up', 'consult', 'old_record')),
  bp_sys       INTEGER,
  bp_dia       INTEGER,
  pulse        INTEGER,
  weight_kg    REAL,
  spo2         INTEGER,
  complaint    TEXT,
  examination  TEXT,
  assessment   TEXT,
  plan         TEXT,
  next_visit   TEXT,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_visits_patient_date ON visits(patient_id, visit_date);
CREATE INDEX idx_visits_date ON visits(visit_date);

-- ---------- drugs & prescriptions ----------
CREATE TABLE drugs (
  id            TEXT PRIMARY KEY,
  brand_name    TEXT NOT NULL UNIQUE COLLATE NOCASE,
  generic_name  TEXT,
  strength      TEXT,
  form          TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE rx_items (
  id            TEXT PRIMARY KEY,
  visit_id      TEXT NOT NULL REFERENCES visits(id),
  position      INTEGER NOT NULL DEFAULT 0,
  drug_id       TEXT REFERENCES drugs(id),
  drug_name     TEXT NOT NULL,                 -- always stored, even when drug_id is set
  dose          TEXT,
  frequency     TEXT,
  duration      TEXT,
  instructions  TEXT,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'continued', 'changed', 'stopped'))
);
CREATE INDEX idx_rx_visit ON rx_items(visit_id);

-- ---------- investigations ----------
CREATE TABLE investigations (
  id          TEXT PRIMARY KEY,
  patient_id  TEXT NOT NULL REFERENCES patients(id),
  visit_id    TEXT REFERENCES visits(id),
  type        TEXT NOT NULL DEFAULT 'lab' CHECK (type IN ('lab', 'echo', 'ecg', 'imaging', 'other')),
  name        TEXT NOT NULL,
  result      TEXT,
  unit        TEXT,
  done_on     TEXT,
  created_by  TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_inv_patient ON investigations(patient_id, done_on);

-- ---------- files (images live in R2; this is the index) ----------
CREATE TABLE attachments (
  id             TEXT PRIMARY KEY,
  patient_id     TEXT NOT NULL REFERENCES patients(id),
  visit_id       TEXT REFERENCES visits(id),
  kind           TEXT NOT NULL DEFAULT 'old_card' CHECK (kind IN ('old_card', 'report', 'image', 'other')),
  storage_key    TEXT NOT NULL UNIQUE,
  mime           TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL,
  original_name  TEXT,
  page           INTEGER,
  caption        TEXT,
  ocr_status     TEXT NOT NULL DEFAULT 'none' CHECK (ocr_status IN ('none', 'pending', 'done', 'reviewed')),
  ocr_json       TEXT,
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX idx_att_patient ON attachments(patient_id, created_at);

-- ---------- audit ----------
CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  at           TEXT NOT NULL,
  user_id      TEXT,
  action       TEXT NOT NULL,      -- create | update | delete | login | …
  entity       TEXT NOT NULL,      -- patient | visit | user | attachment | …
  entity_id    TEXT,
  before_json  TEXT,
  after_json   TEXT
);
CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);
CREATE INDEX idx_audit_at ON audit_log(at);
