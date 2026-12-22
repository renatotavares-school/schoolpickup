CREATE TABLE IF NOT EXISTS school_pickup.school_settings (
  school_id uuid PRIMARY KEY REFERENCES school_pickup.schools(id) ON DELETE CASCADE,
  recall_interval_minutes integer NOT NULL DEFAULT 1 CHECK (recall_interval_minutes BETWEEN 1 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now()
);
