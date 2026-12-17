import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './security.ts';

export type DbInstance = DatabaseSync;

export function createDatabase(dbPath?: string): DbInstance {
  const resolvedPath =
    dbPath ||
    process.env.COOP_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'cooperative.db');

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  initSchema(db);
  seedInitialData(db);
  return db;
}

function initSchema(db: DbInstance): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organization_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      org_name_bn TEXT NOT NULL DEFAULT 'বন্ধুত্বের বন্ধন যুব সংঘ',
      org_name_en TEXT NOT NULL DEFAULT 'Bondhutter-Bondhon',
      org_type TEXT NOT NULL DEFAULT 'Social Cooperative and Savings Organization',
      logo_url TEXT DEFAULT '',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      establishment_year INTEGER NOT NULL DEFAULT 2023,
      financial_year_start_month INTEGER NOT NULL DEFAULT 1 CHECK (financial_year_start_month BETWEEN 1 AND 12),
      monthly_contribution_poisha INTEGER NOT NULL DEFAULT 100000,
      initial_deposit_poisha INTEGER NOT NULL DEFAULT 500000,
      membership_rules TEXT DEFAULT '',
      contribution_rules TEXT DEFAULT '',
      allow_self_approval INTEGER NOT NULL DEFAULT 0 CHECK (allow_self_approval IN (0, 1)),
      default_language TEXT NOT NULL DEFAULT 'bn' CHECK (default_language IN ('bn', 'en')),
      default_theme TEXT NOT NULL DEFAULT 'light' CHECK (default_theme IN ('light', 'dark')),
      notify_pending_approvals INTEGER NOT NULL DEFAULT 1,
      notify_new_members INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name_bn TEXT NOT NULL,
      name_en TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
      is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name_bn TEXT NOT NULL,
      name_en TEXT NOT NULL,
      module TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_code TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      full_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      nominee_name TEXT DEFAULT '',
      nominee_relation TEXT DEFAULT '',
      nominee_mobile TEXT DEFAULT '',
      nominee_nid TEXT DEFAULT '',
      membership_date TEXT NOT NULL DEFAULT (date('now')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended', 'resigned', 'expelled')),
      must_change_password INTEGER NOT NULL DEFAULT 0,
      preferred_language TEXT NOT NULL DEFAULT 'bn' CHECK (preferred_language IN ('bn', 'en')),
      preferred_theme TEXT NOT NULL DEFAULT 'light' CHECK (preferred_theme IN ('light', 'dark')),
      token_version INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT '',
      approved_by INTEGER REFERENCES members(id),
      approved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS member_positions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
      is_primary INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      assigned_by INTEGER REFERENCES members(id)
    );

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_code TEXT UNIQUE NOT NULL,
      bank_name TEXT NOT NULL,
      branch_name TEXT NOT NULL,
      account_holder TEXT NOT NULL,
      account_number TEXT NOT NULL,
      opening_balance_poisha INTEGER NOT NULL DEFAULT 0 CHECK (opening_balance_poisha >= 0),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name_bn TEXT NOT NULL,
      name_en TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      estimated_budget_poisha INTEGER NOT NULL DEFAULT 0 CHECK (estimated_budget_poisha >= 0),
      approved_budget_poisha INTEGER NOT NULL DEFAULT 0 CHECK (approved_budget_poisha >= 0),
      start_date TEXT DEFAULT '',
      completion_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'on_hold', 'cancelled')),
      responsible_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_code TEXT UNIQUE NOT NULL,
      idempotency_key TEXT UNIQUE,
      tx_date TEXT NOT NULL DEFAULT (date('now')),
      tx_type TEXT NOT NULL CHECK (tx_type IN (
        'member_contribution', 'initial_deposit', 'monthly_contribution', 'donation', 'other_income',
        'expense', 'bank_deposit', 'bank_withdrawal', 'bank_transfer', 'reversal'
      )),
      entry_kind TEXT NOT NULL CHECK (entry_kind IN ('income', 'expense', 'transfer', 'reversal')),
      amount_poisha INTEGER NOT NULL CHECK (amount_poisha > 0),
      category_id INTEGER REFERENCES expense_categories(id) ON DELETE SET NULL,
      member_id INTEGER REFERENCES members(id) ON DELETE RESTRICT,
      bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE RESTRICT,
      target_bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE RESTRICT,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      reversed_transaction_id INTEGER REFERENCES transactions(id) ON DELETE RESTRICT,
      description TEXT NOT NULL,
      receipt_name TEXT DEFAULT '',
      receipt_data_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
      submitted_by INTEGER NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
      approved_by INTEGER REFERENCES members(id) ON DELETE RESTRICT,
      approved_at TEXT,
      rejection_reason TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transaction_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK (action IN ('submitted', 'approved', 'rejected', 'cancelled', 'reversed')),
      actor_member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
      remarks TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS project_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL CHECK (entity_type IN ('member', 'transaction', 'project', 'organization')),
      entity_id INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL CHECK (file_size > 0),
      data_url TEXT NOT NULL,
      uploaded_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL DEFAULT 'System',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      record_id TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
      published_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
      required_permission TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'system',
      related_entity_type TEXT,
      related_entity_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_reads (
      notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (notification_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);
    CREATE INDEX IF NOT EXISTS idx_member_positions_active ON member_positions(member_id) WHERE ended_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_transactions_status_date ON transactions(status, tx_date DESC);
    CREATE INDEX IF NOT EXISTS idx_transactions_member ON transactions(member_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_bank ON transactions(bank_account_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_project ON transactions(project_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'Audit logs are strictly immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'Audit logs cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_approved_tx_immutable_update
    BEFORE UPDATE ON transactions
    WHEN OLD.status = 'approved'
    BEGIN
      SELECT RAISE(ABORT, 'Approved transactions cannot be modified directly. Create a reversal instead.');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_approved_tx_immutable_delete
    BEFORE DELETE ON transactions
    WHEN OLD.status = 'approved'
    BEGIN
      SELECT RAISE(ABORT, 'Approved transactions cannot be deleted.');
    END;
  `);

  const memberCols = db.prepare('PRAGMA table_info(members)').all() as Array<{ name: string }>;
  if (!memberCols.some((c) => c.name === 'token_version')) {
    db.exec('ALTER TABLE members ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  }
}

function seedInitialData(db: DbInstance): void {
  const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM organization_settings').get() as { cnt: number };
  if (settingsCount.cnt === 0) {
    db.prepare(`
      INSERT INTO organization_settings (
        id, org_name_bn, org_name_en, org_type, address, phone, email,
        establishment_year, financial_year_start_month,
        monthly_contribution_poisha, initial_deposit_poisha,
        membership_rules, contribution_rules
      ) VALUES (
        1,
        'বন্ধুত্বের বন্ধন যুব সংঘ',
        'Bondhutter-Bondhon',
        'সামাজিক সমবায় ও সঞ্চয় সংগঠন',
        'ঢাকা, বাংলাদেশ',
        '+880 1700-000000',
        'contact@bondhutter-bondhon.org',
        2023,
        1,
        100000,
        500000,
        'নতুন সদস্যপদের জন্য ন্যূনতম ১৮ বছর বয়স এবং কার্যকরী কমিটির অনুমোদন আবশ্যক।',
        'প্রতি মাসের ১০ তারিখের মধ্যে মাসিক সঞ্চয় জমা প্রদান করতে হবে।'
      )
    `).run();
  }

  const permissionsSeed: Array<[string, string, string, string]> = [
    ['view_dashboard', 'ড্যাশবোর্ড দেখা', 'View Dashboard', 'dashboard'],
    ['view_members', 'সদস্য তালিকা দেখা', 'View Members', 'members'],
    ['add_members', 'নতুন সদস্য যোগ করা', 'Add Members', 'members'],
    ['edit_members', 'সদস্য তথ্য সম্পাদনা', 'Edit Members', 'members'],
    ['approve_members', 'সদস্যপদ অনুমোদন', 'Approve Members', 'members'],
    ['view_financials', 'আর্থিক হিসাব দেখা', 'View Financial Records', 'finance'],
    ['record_deposits', 'জমা এন্ট্রি করা', 'Record Deposits', 'finance'],
    ['record_expenses', 'ব্যয় এন্ট্রি করা', 'Record Expenses', 'finance'],
    ['approve_transactions', 'লেনদেন অনুমোদন করা', 'Approve Transactions', 'finance'],
    ['reverse_transactions', 'লেনদেন রিভার্স করা', 'Reverse Transactions', 'finance'],
    ['manage_banks', 'ব্যাংক হিসাব ব্যবস্থাপনা', 'Manage Bank Accounts', 'banks'],
    ['manage_projects', 'উন্নয়ন প্রকল্প ব্যবস্থাপনা', 'Manage Projects', 'projects'],
    ['generate_reports', 'প্রতিবেদন তৈরি ও ডাউনলোড', 'Generate Reports', 'reports'],
    ['view_audit_logs', 'অডিট লগ দেখা', 'View Audit Logs', 'audit'],
    ['manage_settings', 'সংগঠনের সেটিংস পরিবর্তন', 'Manage Organization Settings', 'settings'],
    ['manage_roles', 'পদবি ও অনুমতি ব্যবস্থাপনা', 'Manage User Roles', 'settings'],
    ['publish_announcements', 'বিজ্ঞপ্তি প্রকাশ করা', 'Publish Announcements', 'notifications'],
  ];

  const insertPerm = db.prepare(`
    INSERT OR IGNORE INTO permissions (code, name_bn, name_en, module) VALUES (?, ?, ?, ?)
  `);
  for (const [code, nameBn, nameEn, mod] of permissionsSeed) {
    insertPerm.run(code, nameBn, nameEn, mod);
  }

  const rolesSeed: Array<[string, string, string, number, number, number, string[]]> = [
    ['president', 'সভাপতি', 'President', 1, 1, 1, permissionsSeed.map((p) => p[0])],
    [
      'vice_president',
      'সহ-সভাপতি',
      'Vice President',
      0,
      1,
      2,
      ['view_dashboard', 'view_members', 'approve_members', 'view_financials', 'approve_transactions', 'manage_projects', 'generate_reports', 'publish_announcements'],
    ],
    [
      'general_secretary',
      'সাধারণ সম্পাদক',
      'General Secretary',
      0,
      1,
      3,
      ['view_dashboard', 'view_members', 'add_members', 'edit_members', 'approve_members', 'view_financials', 'record_deposits', 'record_expenses', 'manage_projects', 'generate_reports', 'view_audit_logs', 'publish_announcements'],
    ],
    [
      'assistant_general_secretary',
      'সহ-সাধারণ সম্পাদক',
      'Assistant General Secretary',
      0,
      1,
      4,
      ['view_dashboard', 'view_members', 'add_members', 'edit_members', 'view_financials', 'record_deposits', 'record_expenses', 'manage_projects', 'generate_reports'],
    ],
    [
      'treasurer',
      'কোষাধ্যক্ষ',
      'Treasurer',
      0,
      1,
      5,
      ['view_dashboard', 'view_members', 'view_financials', 'record_deposits', 'record_expenses', 'approve_transactions', 'reverse_transactions', 'manage_banks', 'manage_projects', 'generate_reports'],
    ],
    [
      'organizing_secretary',
      'সাংগঠনিক সম্পাদক',
      'Organizing Secretary',
      0,
      1,
      6,
      ['view_dashboard', 'view_members', 'add_members', 'view_financials', 'manage_projects', 'publish_announcements'],
    ],
    [
      'general_member',
      'সাধারণ সদস্য',
      'General Member',
      0,
      1,
      7,
      ['view_dashboard'],
    ],
  ];

  const existingRoleCount = (db.prepare('SELECT COUNT(*) AS cnt FROM roles').get() as { cnt: number }).cnt;
  if (existingRoleCount === 0) {
    const insertRole = db.prepare(`
      INSERT INTO roles (slug, name_bn, name_en, is_admin, is_system, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const getPerm = db.prepare('SELECT id FROM permissions WHERE code = ?');
    const insertRp = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');

    for (const [slug, nameBn, nameEn, isAdmin, isSystem, sortOrder, permCodes] of rolesSeed) {
      const res = insertRole.run(slug, nameBn, nameEn, isAdmin, isSystem, sortOrder);
      const roleId = Number(res.lastInsertRowid);
      for (const code of permCodes) {
        const perm = getPerm.get(code) as { id: number } | undefined;
        if (perm) {
          insertRp.run(roleId, perm.id);
        }
      }
    }
  }

  const categoriesSeed: Array<[string, string, string, 'income' | 'expense']> = [
    ['inc_member_contrib', 'সদস্য চাঁদা ও অবদান', 'Member Contributions', 'income'],
    ['inc_initial_deposit', 'প্রাথমিক সদস্যপদ জমা', 'Initial Membership Deposits', 'income'],
    ['inc_monthly_contrib', 'মাসিক চাঁদা', 'Monthly Contributions', 'income'],
    ['inc_donation', 'অনুদান', 'Donations', 'income'],
    ['inc_other', 'অন্যান্য আয়', 'Other Income', 'income'],
    ['exp_org_dev', 'সাংগঠনিক উন্নয়ন', 'Organizational Development', 'expense'],
    ['exp_office', 'অফিস খরচ', 'Office Expenses', 'expense'],
    ['exp_equipment', 'সরঞ্জাম ক্রয়', 'Equipment Purchases', 'expense'],
    ['exp_meeting', 'সভা ও আপ্যায়ন খরচ', 'Meeting Expenses', 'expense'],
    ['exp_transport', 'যাতায়াত ও পরিবহন', 'Transportation', 'expense'],
    ['exp_admin', 'প্রশাসনিক খরচ', 'Administrative Expenses', 'expense'],
    ['exp_other', 'অন্যান্য ব্যয়', 'Other Expenses', 'expense'],
  ];

  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO expense_categories (code, name_bn, name_en, kind) VALUES (?, ?, ?, ?)
  `);
  for (const [code, nameBn, nameEn, kind] of categoriesSeed) {
    insertCat.run(code, nameBn, nameEn, kind);
  }

  // Seed initial 6 founding members if members table is empty (no hardcoded passwords unless ADMIN_PASSWORD env var is provided)
  const memberCount = (db.prepare('SELECT COUNT(*) AS cnt FROM members').get() as { cnt: number }).cnt;
  if (memberCount === 0) {
    const adminEnvPass = process.env.ADMIN_PASSWORD?.trim();
    const adminHash = adminEnvPass ? hashPassword(adminEnvPass) : null;

    const initialSix: Array<{
      code: string;
      username: string;
      fullName: string;
      mobile: string;
      roleSlug: string;
      hash: string | null;
    }> = [
      { code: 'BBZS-2023-001', username: 'president', fullName: 'প্রতিষ্ঠাতা সভাপতি', mobile: '01700000001', roleSlug: 'president', hash: adminHash },
      { code: 'BBZS-2023-002', username: 'vice_president', fullName: 'প্রতিষ্ঠাতা সহ-সভাপতি', mobile: '01700000002', roleSlug: 'vice_president', hash: null },
      { code: 'BBZS-2023-003', username: 'general_secretary', fullName: 'প্রতিষ্ঠাতা সাধারণ সম্পাদক', mobile: '01700000003', roleSlug: 'general_secretary', hash: null },
      { code: 'BBZS-2023-004', username: 'asst_secretary', fullName: 'প্রতিষ্ঠাতা সহ-সাধারণ সম্পাদক', mobile: '01700000004', roleSlug: 'assistant_general_secretary', hash: null },
      { code: 'BBZS-2023-005', username: 'treasurer', fullName: 'প্রতিষ্ঠাতা কোষাধ্যক্ষ', mobile: '01700000005', roleSlug: 'treasurer', hash: null },
      { code: 'BBZS-2023-006', username: 'organizing_secretary', fullName: 'প্রতিষ্ঠাতা সাংগঠনিক সম্পাদক', mobile: '01700000006', roleSlug: 'organizing_secretary', hash: null },
    ];

    const insertMember = db.prepare(`
      INSERT INTO members (member_code, username, password_hash, full_name, mobile, membership_date, status)
      VALUES (?, ?, ?, ?, ?, '2023-01-01', 'active')
    `);
    const getRole = db.prepare('SELECT id FROM roles WHERE slug = ?');
    const insertMp = db.prepare('INSERT INTO member_positions (member_id, role_id, is_primary) VALUES (?, ?, 1)');

    for (const m of initialSix) {
      const res = insertMember.run(m.code, m.username, m.hash, m.fullName, m.mobile);
      const memberId = Number(res.lastInsertRowid);
      const role = getRole.get(m.roleSlug) as { id: number } | undefined;
      if (role) {
        insertMp.run(memberId, role.id);
      }
    }
  } else if (process.env.ADMIN_PASSWORD?.trim()) {
    // If ADMIN_PASSWORD is configured in env, ensure the primary admin account matches or uses env override cleanly
    const adminMember = db.prepare(`
      SELECT m.id FROM members m
      JOIN member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL
      JOIN roles r ON r.id = mp.role_id
      WHERE r.is_admin = 1
      ORDER BY m.id ASC LIMIT 1
    `).get() as { id: number } | undefined;
    if (adminMember) {
      db.prepare('UPDATE members SET password_hash = ? WHERE id = ?').run(
        hashPassword(process.env.ADMIN_PASSWORD.trim()),
        adminMember.id
      );
    }
  }
}
