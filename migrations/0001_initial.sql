-- School Pickup MVP — Neon PostgreSQL schema
-- Run once in Neon SQL Editor using a privileged migration role.
-- Never expose DATABASE_URL or owner credentials in browser code.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS school_pickup;
CREATE TYPE school_pickup.user_role AS ENUM ('admin', 'gate', 'guardian');
CREATE TYPE school_pickup.attendance_event_type AS ENUM ('check_in', 'check_out');
CREATE TYPE school_pickup.pickup_request_status AS ENUM ('pending', 'announced', 'completed', 'cancelled', 'expired');
CREATE TYPE school_pickup.pickup_request_source AS ENUM ('gate', 'guardian_app', 'guardian_qr', 'third_party_qr');

CREATE TABLE IF NOT EXISTS school_pickup.schools (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL,
 timezone TEXT NOT NULL DEFAULT 'Europe/Lisbon', active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS school_pickup.app_users (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), auth_subject TEXT NOT NULL UNIQUE,
 email TEXT, full_name TEXT NOT NULL, role school_pickup.user_role NOT NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS school_pickup.password_credentials (
 user_id UUID PRIMARY KEY REFERENCES school_pickup.app_users(id) ON DELETE CASCADE,
 password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS school_pickup.school_memberships (
 school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES school_pickup.app_users(id) ON DELETE CASCADE,
 PRIMARY KEY (school_id,user_id)
);
CREATE TABLE IF NOT EXISTS school_pickup.students (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 student_number TEXT NOT NULL, cc_encrypted BYTEA, cc_lookup_hmac BYTEA,
 full_name TEXT NOT NULL, school_year TEXT NOT NULL, class_name TEXT NOT NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (school_id,student_number),
 UNIQUE (school_id,cc_lookup_hmac)
);
CREATE TABLE IF NOT EXISTS school_pickup.guardians (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL, full_name TEXT NOT NULL,
 cc_encrypted BYTEA, cc_lookup_hmac BYTEA, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE (school_id,cc_lookup_hmac)
);
CREATE TABLE IF NOT EXISTS school_pickup.student_guardians (
 student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE CASCADE,
 guardian_id UUID NOT NULL REFERENCES school_pickup.guardians(id) ON DELETE CASCADE,
 relationship_label TEXT, PRIMARY KEY (student_id,guardian_id)
);
CREATE TABLE IF NOT EXISTS school_pickup.authorized_pickup_people (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE CASCADE,
 full_name TEXT NOT NULL, cc_encrypted BYTEA, cc_lookup_hmac BYTEA,
 active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS authorized_people_student_idx ON school_pickup.authorized_pickup_people(student_id,active);
CREATE TABLE IF NOT EXISTS school_pickup.pickup_authorizations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE CASCADE,
 authorized_person_id UUID REFERENCES school_pickup.authorized_pickup_people(id) ON DELETE SET NULL,
 created_by_guardian_id UUID NOT NULL REFERENCES school_pickup.guardians(id) ON DELETE RESTRICT,
 third_party_name TEXT NOT NULL, third_party_cc_encrypted BYTEA NOT NULL, third_party_cc_lookup_hmac BYTEA NOT NULL,
 valid_on DATE NOT NULL, token_hash BYTEA NOT NULL UNIQUE, expires_at TIMESTAMPTZ,
 used_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pickup_authorizations_student_date_idx ON school_pickup.pickup_authorizations(student_id,valid_on);
CREATE TABLE IF NOT EXISTS school_pickup.attendance_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE RESTRICT,
 event_type school_pickup.attendance_event_type NOT NULL,
 recorded_by_user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL,
 pickup_authorization_id UUID REFERENCES school_pickup.pickup_authorizations(id) ON DELETE SET NULL,
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(), notes TEXT
);
CREATE INDEX IF NOT EXISTS attendance_student_time_idx ON school_pickup.attendance_events(student_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS attendance_school_time_idx ON school_pickup.attendance_events(school_id,occurred_at DESC);
CREATE TABLE IF NOT EXISTS school_pickup.pickup_requests (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 student_id UUID NOT NULL REFERENCES school_pickup.students(id) ON DELETE RESTRICT,
 requested_by_user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL,
 source school_pickup.pickup_request_source NOT NULL,
 status school_pickup.pickup_request_status NOT NULL DEFAULT 'pending',
 pickup_authorization_id UUID REFERENCES school_pickup.pickup_authorizations(id) ON DELETE SET NULL,
 announced_count INTEGER NOT NULL DEFAULT 0 CHECK (announced_count >= 0),
 requested_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_announced_at TIMESTAMPTZ,
 completed_at TIMESTAMPTZ, cancelled_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_pickup_per_student ON school_pickup.pickup_requests(school_id,student_id)
 WHERE status IN ('pending','announced');
CREATE INDEX IF NOT EXISTS pickup_queue_idx ON school_pickup.pickup_requests(school_id,status,requested_at);
CREATE TABLE IF NOT EXISTS school_pickup.audit_logs (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 actor_user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL,
 action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id UUID,
 metadata JSONB NOT NULL DEFAULT '{}'::jsonb, occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_school_time_idx ON school_pickup.audit_logs(school_id,occurred_at DESC);
CREATE TABLE IF NOT EXISTS school_pickup.import_jobs (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), school_id UUID NOT NULL REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
 created_by_user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL,
 file_name TEXT, status TEXT NOT NULL DEFAULT 'pending', rows_total INTEGER NOT NULL DEFAULT 0,
 rows_imported INTEGER NOT NULL DEFAULT 0, error_report JSONB NOT NULL DEFAULT '[]'::jsonb,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), completed_at TIMESTAMPTZ
);
CREATE OR REPLACE VIEW school_pickup.student_presence AS
SELECT s.id AS student_id,s.school_id,s.student_number,s.full_name,s.school_year,s.class_name,
 COALESCE(last_event.event_type='check_in',FALSE) AS is_inside,last_event.occurred_at AS last_attendance_at
FROM school_pickup.students s
LEFT JOIN LATERAL (
 SELECT ae.event_type,ae.occurred_at FROM school_pickup.attendance_events ae
 WHERE ae.student_id=s.id ORDER BY ae.occurred_at DESC,ae.id DESC LIMIT 1
) last_event ON TRUE
WHERE s.active=TRUE;
COMMIT;
-- Before production: least-privilege runtime DB role; managed-key encryption for ID documents;
-- QR token hashing/expiry/revocation; retention policy; school/role isolation tests; security and GDPR review.
