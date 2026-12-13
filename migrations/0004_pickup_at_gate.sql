-- Add the new lifecycle state before creating indexes that reference it.
ALTER TYPE school_pickup.pickup_request_status ADD VALUE IF NOT EXISTS 'at_gate';

ALTER TABLE school_pickup.pickup_requests
  ADD COLUMN IF NOT EXISTS at_gate_at TIMESTAMPTZ;

DROP INDEX IF EXISTS school_pickup.one_active_pickup_per_student;
CREATE UNIQUE INDEX one_active_pickup_per_student
  ON school_pickup.pickup_requests(school_id, student_id)
  WHERE status IN ('pending','announced','at_gate');

CREATE INDEX IF NOT EXISTS pickup_queue_idx
  ON school_pickup.pickup_requests(school_id,status,requested_at);
