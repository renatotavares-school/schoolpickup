-- One-day temporary pickup authorizations created by guardians.
BEGIN;
CREATE TABLE IF NOT EXISTS school_pickup.temporary_pickup_authorizations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 created_by_user_id UUID NOT NULL REFERENCES school_pickup.app_users(id) ON DELETE CASCADE,
 full_name TEXT NOT NULL,
 phone TEXT NOT NULL,
 cc_encrypted BYTEA NOT NULL,
 authorized_date DATE NOT NULL,
 token_hash BYTEA NOT NULL UNIQUE,
 token_encrypted BYTEA NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 revoked_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS school_pickup.temporary_pickup_authorization_students (
 authorization_id UUID NOT NULL REFERENCES school_pickup.temporary_pickup_authorizations(id) ON DELETE CASCADE,
 student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE CASCADE,
 PRIMARY KEY (authorization_id, student_id)
);
CREATE INDEX IF NOT EXISTS temporary_pickup_authorizations_school_date_idx ON school_pickup.temporary_pickup_authorizations(school_id, authorized_date, revoked_at);
CREATE INDEX IF NOT EXISTS temporary_pickup_authorization_students_student_idx ON school_pickup.temporary_pickup_authorization_students(student_id);
COMMIT;
