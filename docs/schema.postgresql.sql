-- PostgreSQL-Compatible Relational Schema for BijliAI
-- Mirrors server/db.ts SQLite tables for seamless production database migration

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('consumer', 'officer', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  zone TEXT NOT NULL,
  description TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  default_department_id INTEGER REFERENCES departments(id),
  sla_hours INTEGER NOT NULL DEFAULT 24,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS consumer_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  consumer_number TEXT NOT NULL,
  meter_number TEXT DEFAULT '',
  district TEXT NOT NULL,
  locality TEXT NOT NULL,
  address TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS officer_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL UNIQUE,
  designation TEXT NOT NULL,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  assigned_district TEXT NOT NULL,
  assigned_localities TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  complaint_code TEXT NOT NULL UNIQUE,
  consumer_id INTEGER NOT NULL REFERENCES users(id),
  category_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  original_language TEXT NOT NULL DEFAULT 'en',
  translated_description TEXT DEFAULT '',
  district TEXT NOT NULL,
  locality TEXT NOT NULL,
  landmark TEXT DEFAULT '',
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  consumer_number TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted',
  priority TEXT NOT NULL DEFAULT 'medium',
  sla_due_at TIMESTAMPTZ,
  sla_breached BOOLEAN NOT NULL DEFAULT FALSE,
  escalated_at TIMESTAMPTZ,
  reopen_count INTEGER NOT NULL DEFAULT 0,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notices (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  notice_type TEXT NOT NULL CHECK (notice_type IN ('planned', 'emergency', 'general', 'safety')),
  locality TEXT NOT NULL,
  district TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  affected_consumers INTEGER,
  helpline TEXT NOT NULL DEFAULT '1912',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  posted_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outage_reports (
  id SERIAL PRIMARY KEY,
  locality TEXT NOT NULL,
  district TEXT NOT NULL,
  consumer_id INTEGER REFERENCES users(id),
  reporter_ip TEXT,
  has_power BOOLEAN NOT NULL,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  grouped_with_cluster_id INTEGER
);

CREATE TABLE IF NOT EXISTS notice_subscriptions (
  id SERIAL PRIMARY KEY,
  locality TEXT NOT NULL,
  district TEXT NOT NULL,
  contact_value TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
