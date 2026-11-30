-- New patient form: one free-text "diagnosis" box (replaces allergies/notes/address in the app),
-- and a registration date the assistant confirms (created_at stays as the exact system time).
ALTER TABLE patients ADD COLUMN diagnosis TEXT;
ALTER TABLE patients ADD COLUMN registered_on TEXT;

-- Keep anything already typed into the old boxes.
UPDATE patients
   SET diagnosis = NULLIF(TRIM(
         COALESCE(allergies, '') ||
         CASE WHEN allergies IS NOT NULL AND allergies != '' AND notes IS NOT NULL AND notes != '' THEN char(10) ELSE '' END ||
         COALESCE(notes, '')), '');

UPDATE patients SET registered_on = substr(created_at, 1, 10) WHERE registered_on IS NULL;
