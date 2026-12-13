-- Store a snapshot of the person responsible for each pickup.
ALTER TABLE school_pickup.pickup_requests
  ADD COLUMN IF NOT EXISTS pickup_person_name TEXT,
  ADD COLUMN IF NOT EXISTS pickup_person_cc_encrypted BYTEA,
  ADD COLUMN IF NOT EXISTS pickup_person_role TEXT;

