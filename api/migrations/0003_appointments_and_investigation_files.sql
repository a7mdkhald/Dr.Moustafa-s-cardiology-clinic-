-- 1) Today's list: one row per patient per day, with a status the staff can update.
--    Rows are created automatically from a visit's "next visit" date, or manually (walk-ins / check-in).
CREATE TABLE appointments (
  id             TEXT PRIMARY KEY,
  patient_id     TEXT NOT NULL REFERENCES patients(id),
  date           TEXT NOT NULL,                       -- YYYY-MM-DD
  status         TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'arrived', 'done', 'cancelled')),
  source         TEXT NOT NULL DEFAULT 'next_visit' CHECK (source IN ('next_visit', 'walk_in', 'manual')),
  from_visit_id  TEXT REFERENCES visits(id),          -- the visit that booked it (next_visit)
  visit_id       TEXT REFERENCES visits(id),          -- the visit that completed it
  note           TEXT,
  arrived_at     TEXT,
  done_at        TEXT,
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (patient_id, date)
);
CREATE INDEX idx_appt_date ON appointments(date, status);
CREATE INDEX idx_appt_patient ON appointments(patient_id, date);

-- Backfill from visits already recorded.
INSERT OR IGNORE INTO appointments (id, patient_id, date, status, source, from_visit_id, created_by, created_at, updated_at)
SELECT lower(hex(randomblob(16))), v.patient_id, v.next_visit, 'scheduled', 'next_visit', v.id, v.created_by, v.created_at, v.updated_at
  FROM visits v
 WHERE v.next_visit IS NOT NULL AND v.deleted_at IS NULL
 ORDER BY v.created_at DESC;

UPDATE appointments
   SET status = 'done',
       done_at = updated_at,
       visit_id = (SELECT v.id FROM visits v WHERE v.patient_id = appointments.patient_id AND v.visit_date = appointments.date AND v.deleted_at IS NULL LIMIT 1)
 WHERE EXISTS (SELECT 1 FROM visits v WHERE v.patient_id = appointments.patient_id AND v.visit_date = appointments.date AND v.deleted_at IS NULL);

-- 2) Images (echo, lab report, ECG…) attached to a specific investigation.
ALTER TABLE attachments ADD COLUMN investigation_id TEXT REFERENCES investigations(id);
CREATE INDEX idx_att_investigation ON attachments(investigation_id);
