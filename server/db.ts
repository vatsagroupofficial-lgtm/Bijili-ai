import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, UPLOAD_DIR } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }
  const targetPath = customPath || DB_PATH;
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  initializeSchema(db);
  dbInstance = db;
  return db;
}

export function resetDbForTests(db: DatabaseSync): void {
  dbInstance = db;
  db.exec('PRAGMA foreign_keys = ON;');
  initializeSchema(db);
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('consumer', 'officer', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      zone TEXT NOT NULL,
      description TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      default_department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      sla_hours INTEGER NOT NULL DEFAULT 24,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS consumer_profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      consumer_number TEXT NOT NULL,
      meter_number TEXT,
      district TEXT NOT NULL,
      locality TEXT NOT NULL,
      address TEXT NOT NULL,
      feeder_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS officer_profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      employee_code TEXT NOT NULL UNIQUE,
      designation TEXT NOT NULL,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      assigned_district TEXT NOT NULL,
      assigned_localities TEXT NOT NULL,
      is_available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_code TEXT NOT NULL UNIQUE,
      consumer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category_slug TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      original_language TEXT NOT NULL DEFAULT 'en',
      translated_description TEXT,
      district TEXT NOT NULL,
      locality TEXT NOT NULL,
      landmark TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      consumer_number TEXT,
      status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','acknowledged','assigned','in_progress','inspection_scheduled','resolved','closed')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('critical','high','medium','low')),
      sla_due_at TEXT,
      sla_breached INTEGER NOT NULL DEFAULT 0,
      escalated_at TEXT,
      reopen_count INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS complaint_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_role TEXT NOT NULL,
      message TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_preview TEXT NOT NULL,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued_stub',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      officer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      assigned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      changed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notes TEXT NOT NULL,
      field_inspection_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_analysis_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL UNIQUE REFERENCES complaints(id) ON DELETE CASCADE,
      engine_mode TEXT NOT NULL CHECK(engine_mode IN ('gemini', 'rule_based_fallback')),
      model_name TEXT NOT NULL,
      detected_language TEXT NOT NULL,
      predicted_category TEXT NOT NULL,
      confidence_score REAL NOT NULL,
      priority_recommendation TEXT NOT NULL CHECK(priority_recommendation IN ('critical','high','medium','low')),
      priority_reason TEXT NOT NULL,
      summary TEXT NOT NULL,
      sentiment TEXT NOT NULL,
      safety_flags_json TEXT NOT NULL DEFAULT '[]',
      recommended_department TEXT NOT NULL,
      recommended_action TEXT NOT NULL,
      embedding_json TEXT NOT NULL DEFAULT '[]',
      disclaimer TEXT NOT NULL,
      analyzed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_similarity_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cluster_code TEXT NOT NULL UNIQUE,
      locality TEXT NOT NULL,
      district TEXT NOT NULL,
      primary_category TEXT NOT NULL,
      suspected_common_issue TEXT NOT NULL,
      recommended_investigation TEXT NOT NULL,
      avg_similarity_score REAL NOT NULL,
      complaint_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','under_inspection','resolved')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_cluster_members (
      cluster_id INTEGER NOT NULL REFERENCES complaint_similarity_groups(id) ON DELETE CASCADE,
      complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      similarity_score REAL NOT NULL,
      PRIMARY KEY (cluster_id, complaint_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      complaint_id INTEGER REFERENCES complaints(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'status_update',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL UNIQUE REFERENCES complaints(id) ON DELETE CASCADE,
      consumer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comments TEXT NOT NULL,
      resolved_satisfactorily INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      notice_type TEXT NOT NULL CHECK(notice_type IN ('planned', 'emergency', 'general', 'safety')),
      locality TEXT NOT NULL,
      district TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT,
      affected_consumers INTEGER,
      helpline TEXT NOT NULL DEFAULT '1912',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      posted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS outage_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      locality TEXT NOT NULL,
      district TEXT NOT NULL,
      consumer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reporter_ip TEXT,
      has_power INTEGER NOT NULL CHECK(has_power IN (0, 1)),
      reported_at TEXT NOT NULL DEFAULT (datetime('now')),
      grouped_with_cluster_id INTEGER REFERENCES complaint_similarity_groups(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notice_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      locality TEXT NOT NULL,
      district TEXT NOT NULL,
      contact_value TEXT NOT NULL,
      channel TEXT NOT NULL CHECK(channel IN ('email', 'sms')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      remember_me INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_complaints_consumer ON complaints(consumer_id);
    CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
    CREATE INDEX IF NOT EXISTS idx_complaints_priority ON complaints(priority);
    CREATE INDEX IF NOT EXISTS idx_complaints_locality ON complaints(district, locality);
    CREATE INDEX IF NOT EXISTS idx_complaints_category ON complaints(category_slug);
    CREATE INDEX IF NOT EXISTS idx_assignments_officer ON complaint_assignments(officer_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_comments_complaint ON complaint_comments(complaint_id);
    CREATE INDEX IF NOT EXISTS idx_notices_locality ON notices(locality, district);
    CREATE INDEX IF NOT EXISTS idx_notices_type_active ON notices(notice_type, is_active);
    CREATE INDEX IF NOT EXISTS idx_notices_starts ON notices(starts_at);
    CREATE INDEX IF NOT EXISTS idx_outage_reports_loc ON outage_reports(locality, reported_at);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id, revoked_at);
  `);

  const cols = db.prepare(`PRAGMA table_info(complaints)`).all() as Array<{ name: string }>;
  const existingCols = new Set(cols.map((c) => c.name));
  if (!existingCols.has('sla_due_at')) {
    db.exec(`ALTER TABLE complaints ADD COLUMN sla_due_at TEXT;`);
  }
  if (!existingCols.has('sla_breached')) {
    db.exec(`ALTER TABLE complaints ADD COLUMN sla_breached INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!existingCols.has('escalated_at')) {
    db.exec(`ALTER TABLE complaints ADD COLUMN escalated_at TEXT;`);
  }
  if (!existingCols.has('reopen_count')) {
    db.exec(`ALTER TABLE complaints ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0;`);
  }
  db.exec(`
    UPDATE complaints
    SET sla_due_at = datetime(created_at, '+24 hours')
    WHERE sla_due_at IS NULL;
  `);
}
