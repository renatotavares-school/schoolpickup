-- Student QR credentials. Raw tokens are encrypted at rest and indexed only by SHA-256 hash.
BEGIN;
CREATE TABLE IF NOT EXISTS school_pickup.student_qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE CASCADE,
  token_hash BYTEA NOT NULL UNIQUE,
  token_encrypted BYTEA NOT NULL,
  created_by_user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_student_qr_per_student
  ON school_pickup.student_qr_codes(student_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS student_qr_school_idx
  ON school_pickup.student_qr_codes(school_id, revoked_at);
COMMIT;
