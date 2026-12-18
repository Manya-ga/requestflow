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
