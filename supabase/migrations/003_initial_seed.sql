-- ============================================================================
-- Migration 003: Idempotent Seed Data for বন্ধুত্বের বন্ধন যুব সংঘ
-- Safe on existing databases (ON CONFLICT DO NOTHING)
-- ============================================================================

INSERT INTO public.organization_settings (
  id, org_name_bn, org_name_en, org_type, establishment_year,
  monthly_contribution_amount, initial_deposit_amount, default_language, default_theme
)
VALUES (
  1,
  'বন্ধুত্বের বন্ধন যুব সংঘ',
  'Bondhutter-Bondhon',
  'Social Cooperative and Savings Organization',
  2023,
  1000.00,
  5000.00,
  'bn',
  'light'
)
ON CONFLICT (id) DO NOTHING;

-- 7 Default Organizational Positions
INSERT INTO public.roles (slug, name_bn, name_en, is_admin, is_system, sort_order) VALUES
  ('president', 'সভাপতি', 'President', TRUE, TRUE, 1),
  ('vice_president', 'সহ-সভাপতি', 'Vice President', FALSE, TRUE, 2),
  ('general_secretary', 'সাধারণ সম্পাদক', 'General Secretary', FALSE, TRUE, 3),
  ('assistant_general_secretary', 'সহ-সাধারণ সম্পাদক', 'Assistant General Secretary', FALSE, TRUE, 4),
  ('treasurer', 'কোষাধ্যক্ষ', 'Treasurer', FALSE, TRUE, 5),
  ('organizing_secretary', 'সাংগঠনিক সম্পাদক', 'Organizing Secretary', FALSE, TRUE, 6),
  ('general_member', 'সাধারণ সদস্য', 'General Member', FALSE, TRUE, 7)
ON CONFLICT (slug) DO NOTHING;

-- Granular Permissions
INSERT INTO public.permissions (code, name_bn, name_en, module) VALUES
  ('view_dashboard', 'ড্যাশবোর্ড দেখা', 'View Dashboard', 'dashboard'),
  ('view_members', 'সদস্য তালিকা দেখা', 'View Members', 'members'),
  ('add_members', 'নতুন সদস্য যোগ করা', 'Add Members', 'members'),
  ('edit_members', 'সদস্য তথ্য সম্পাদনা', 'Edit Members', 'members'),
  ('approve_members', 'সদস্যপদ অনুমোদন', 'Approve Members', 'members'),
  ('view_financials', 'আর্থিক হিসাব দেখা', 'View Financial Records', 'finance'),
  ('record_deposits', 'জমা এন্ট্রি করা', 'Record Deposits', 'finance'),
  ('record_expenses', 'ব্যয় এন্ট্রি করা', 'Record Expenses', 'finance'),
  ('approve_transactions', 'লেনদেন অনুমোদন করা', 'Approve Transactions', 'finance'),
  ('reverse_transactions', 'লেনদেন রিভার্স করা', 'Reverse Transactions', 'finance'),
  ('manage_banks', 'ব্যাংক হিসাব ব্যবস্থাপনা', 'Manage Bank Accounts', 'banks'),
  ('manage_projects', 'উন্নয়ন প্রকল্প ব্যবস্থাপনা', 'Manage Projects', 'projects'),
  ('generate_reports', 'প্রতিবেদন তৈরি ও ডাউনলোড', 'Generate Reports', 'reports'),
  ('view_audit_logs', 'অডিট লগ দেখা', 'View Audit Logs', 'audit'),
  ('manage_settings', 'সংগঠনের সেটিংস পরিবর্তন', 'Manage Organization Settings', 'settings'),
  ('manage_roles', 'পদবি ও অনুমতি ব্যবস্থাপনা', 'Manage User Roles', 'settings'),
  ('publish_announcements', 'বিজ্ঞপ্তি প্রকাশ করা', 'Publish Announcements', 'notifications')
ON CONFLICT (code) DO NOTHING;

-- Default Income & Expense Categories
INSERT INTO public.expense_categories (code, name_bn, name_en, kind) VALUES
  ('inc_member_contrib', 'সদস্য চাঁদা ও অবদান', 'Member Contributions', 'income'),
  ('inc_initial_deposit', 'প্রাথমিক সদস্যপদ জমা', 'Initial Membership Deposits', 'income'),
  ('inc_monthly_contrib', 'মাসিক চাঁদা', 'Monthly Contributions', 'income'),
  ('inc_donation', 'অনুদান', 'Donations', 'income'),
  ('inc_other', 'অন্যান্য আয়', 'Other Income', 'income'),
  ('exp_org_dev', 'সাংগঠনিক উন্নয়ন', 'Organizational Development', 'expense'),
  ('exp_office', 'অফিস খরচ', 'Office Expenses', 'expense'),
  ('exp_equipment', 'সরঞ্জাম ক্রয়', 'Equipment Purchases', 'expense'),
  ('exp_meeting', 'সভা ও আপ্যায়ন খরচ', 'Meeting Expenses', 'expense'),
  ('exp_transport', 'যাতায়াত ও পরিবহন', 'Transportation', 'expense'),
  ('exp_admin', 'প্রশাসনিক খরচ', 'Administrative Expenses', 'expense'),
  ('exp_other', 'অন্যান্য ব্যয়', 'Other Expenses', 'expense')
ON CONFLICT (code) DO NOTHING;
