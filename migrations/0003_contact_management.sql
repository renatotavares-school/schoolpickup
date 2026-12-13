BEGIN;
ALTER TABLE school_pickup.guardians ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
CREATE INDEX IF NOT EXISTS guardians_active_cc_idx ON school_pickup.guardians(school_id,cc_lookup_hmac) WHERE active=true;
COMMIT;
