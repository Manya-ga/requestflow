-- Run once against the Vercel-connected PostgreSQL database before deployment.
CREATE TABLE IF NOT EXISTS requestflow_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS requestflow_sessions_expires_at_idx
  ON requestflow_sessions (expires_at);

CREATE TABLE IF NOT EXISTS requestflow_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('CREATOR', 'REVIEWER', 'DEPARTMENT_HANDLER', 'ADMIN')),
  department_id TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE requestflow_users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE requestflow_users DROP CONSTRAINT IF EXISTS requestflow_users_role_check;
ALTER TABLE requestflow_users ADD CONSTRAINT requestflow_users_role_check
  CHECK (role IN ('CREATOR', 'REVIEWER', 'DEPARTMENT_HANDLER', 'ADMIN'));

CREATE TABLE IF NOT EXISTS requestflow_departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO requestflow_departments (id, name, created_at) VALUES
  ('dept-operations', 'Operations', '2026-01-01T00:00:00.000Z'),
  ('dept-finance', 'Finance', '2026-01-01T00:00:00.000Z'),
  ('dept-technology', 'Technology', '2026-01-01T00:00:00.000Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO requestflow_users (id, name, email, password_hash, role, department_id, active) VALUES
  ('creator-1', 'Demo Creator', 'creator@requestflow.demo', NULL, 'CREATOR', 'dept-operations', TRUE),
  ('creator-2', 'Design Creator', 'design.creator@requestflow.demo', NULL, 'CREATOR', 'dept-technology', TRUE),
  ('reviewer-1', 'Demo Manager', 'manager@requestflow.demo', NULL, 'REVIEWER', 'dept-operations', TRUE),
  ('reviewer-2', 'Finance Manager', 'finance.manager@requestflow.demo', NULL, 'REVIEWER', 'dept-finance', TRUE),
  ('reviewer-3', 'Technology Manager', 'technology.manager@requestflow.demo', NULL, 'REVIEWER', 'dept-technology', TRUE),
  ('handler-1', 'Operations Handler', 'handler.operations@requestflow.demo', NULL, 'DEPARTMENT_HANDLER', 'dept-operations', TRUE),
  ('handler-4', 'Operations Handler Backup', 'handler.operations.backup@requestflow.demo', NULL, 'DEPARTMENT_HANDLER', 'dept-operations', TRUE),
  ('handler-2', 'Finance Handler', 'handler.finance@requestflow.demo', NULL, 'DEPARTMENT_HANDLER', 'dept-finance', TRUE),
  ('handler-3', 'Technology Handler', 'handler.technology@requestflow.demo', NULL, 'DEPARTMENT_HANDLER', 'dept-technology', TRUE),
  ('admin-1', 'Demo Administrator', 'admin@requestflow.demo', NULL, 'ADMIN', NULL, TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS requestflow_requests (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL REFERENCES requestflow_users(id),
  assigned_manager_id TEXT NOT NULL REFERENCES requestflow_users(id),
  status TEXT NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS requestflow_requests_status_idx ON requestflow_requests (status);
CREATE INDEX IF NOT EXISTS requestflow_requests_creator_idx ON requestflow_requests (created_by);
CREATE INDEX IF NOT EXISTS requestflow_requests_manager_idx ON requestflow_requests (assigned_manager_id);

CREATE TABLE IF NOT EXISTS requestflow_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES requestflow_users(id),
  request_id TEXT NOT NULL REFERENCES requestflow_requests(id),
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS requestflow_notifications_user_date_idx
  ON requestflow_notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS requestflow_audit_logs (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requestflow_requests(id),
  user_id TEXT NOT NULL REFERENCES requestflow_users(id),
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  comments TEXT
);

CREATE INDEX IF NOT EXISTS requestflow_audit_request_date_idx
  ON requestflow_audit_logs (request_id, occurred_at DESC);
