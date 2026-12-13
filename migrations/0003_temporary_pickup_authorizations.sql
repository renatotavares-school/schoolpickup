-- Extend the existing per-student pickup authorization model for one shared temporary QR covering multiple students.
BEGIN;
ALTER TABLE school_pickup.pickup_authorizations ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE TABLE IF NOT EXISTS school_pickup.pickup_authorization_students (
  authorization_id UUID NOT NULL REFERENCES school_pickup.pickup_authorizations(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE CASCADE,
  PRIMARY KEY (authorization_id, student_id)
);
CREATE INDEX IF NOT EXISTS pickup_authorization_students_student_idx
  ON school_pickup.pickup_authorization_students(student_id);
COMMIT;
