-- RIOTOUS Visitor Analytics Diagnostics Table (Additive, idempotent migration)
CREATE TABLE IF NOT EXISTS analytics_diagnostics (
  id TEXT PRIMARY KEY DEFAULT 'default',
  last_event_received_at TEXT,
  last_event_type TEXT,
  last_db_insert_at TEXT,
  last_db_write_ok INTEGER NOT NULL DEFAULT 1,
  last_error_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  rejected_events_count INTEGER NOT NULL DEFAULT 0,
  rejected_reasons_json TEXT NOT NULL DEFAULT '{}',
  last_test_event_id TEXT,
  last_test_event_at TEXT,
  last_test_verified_at TEXT,
  updated_at TEXT NOT NULL
);

INSERT INTO analytics_diagnostics (id, last_db_write_ok, updated_at)
VALUES ('default', 1, CURRENT_TIMESTAMP)
ON CONFLICT (id) DO NOTHING;
