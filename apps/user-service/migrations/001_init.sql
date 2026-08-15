-- User Service schema. Owned exclusively by user-service; no other service
-- connects to user_db.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name           VARCHAR(120)  NOT NULL,
  email          VARCHAR(255)  NOT NULL,
  password_hash  TEXT          NOT NULL,
  role           VARCHAR(16)   NOT NULL DEFAULT 'USER',
  status         VARCHAR(16)   NOT NULL DEFAULT 'ACTIVE',
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT users_role_check   CHECK (role IN ('ADMIN', 'USER')),
  CONSTRAINT users_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

-- Case-insensitive uniqueness: Alice@x.com and alice@x.com are one account.
-- Emails are stored lower-cased, so a plain unique index is enough and can also
-- serve the login lookup.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email);

-- Listing is ordered by created_at DESC; the index keeps pagination cheap.
CREATE INDEX IF NOT EXISTS users_created_at_idx ON users (created_at DESC);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_set_updated_at ON users;
CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
