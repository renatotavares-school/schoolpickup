-- Add mobile numbers as login identifiers and contact data.
BEGIN;
ALTER TABLE school_pickup.app_users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE school_pickup.guardians ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE school_pickup.authorized_pickup_people ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS app_users_phone_unique ON school_pickup.app_users(phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS guardians_phone_idx ON school_pickup.guardians(phone);
CREATE INDEX IF NOT EXISTS authorized_people_phone_idx ON school_pickup.authorized_pickup_people(phone);
COMMIT;
