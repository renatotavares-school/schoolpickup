BEGIN;
ALTER TABLE school_pickup.authorized_pickup_people
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES school_pickup.app_users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS authorized_person_identity_idx
  ON school_pickup.authorized_pickup_people(school_id,student_id,cc_lookup_hmac)
  WHERE cc_lookup_hmac IS NOT NULL;
CREATE INDEX IF NOT EXISTS guardians_cc_lookup_idx
  ON school_pickup.guardians(school_id,cc_lookup_hmac)
  WHERE cc_lookup_hmac IS NOT NULL;
CREATE INDEX IF NOT EXISTS authorized_people_user_idx
  ON school_pickup.authorized_pickup_people(user_id,active)
  WHERE user_id IS NOT NULL;
COMMIT;
