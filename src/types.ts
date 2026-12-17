export type Language = 'bn' | 'en';
export type ThemeMode = 'light' | 'dark';

export interface OrganizationSettings {
  org_name_bn: string;
  org_name_en: string;
  org_type: string;
  logo_url: string;
  address: string;
  phone: string;
  email: string;
  establishment_year: number;
  financial_year_start_month: number;
  monthly_contribution_poisha: number;
  initial_deposit_poisha: number;
  membership_rules: string;
  contribution_rules: string;
  allow_self_approval: number;
  default_language: Language;
  default_theme: ThemeMode;
}

export interface AuthUser {
  id: number;
  memberCode: string;
  username: string;
  fullName: string;
  mobile: string;
  email: string;
  photoUrl: string;
  status: string;
  mustChangePassword: boolean;
  preferredLanguage: Language;
  preferredTheme: ThemeMode;
  roleId: number | null;
  roleSlug: string;
  roleNameBn: string;
  roleNameEn: string;
  isAdmin: boolean;
  permissions: string[];
}

export interface RoleItem {
  id: number;
  slug: string;
  name_bn: string;
  name_en: string;
  description: string;
  is_admin: number;
  is_system: number;
  sort_order: number;
  permissionIds: number[];
}

export interface PermissionItem {
  id: number;
  code: string;
  name_bn: string;
  name_en: string;
  module: string;
}

export interface MemberItem {
  id: number;
  member_code: string;
  username: string;
  full_name: string;
  mobile: string;
  email: string;
  address: string;
  photo_url: string;
  nominee_name: string;
  nominee_relation: string;
  nominee_mobile: string;
  nominee_nid: string;
  membership_date: string;
  status: 'pending' | 'active' | 'suspended' | 'resigned' | 'expelled';
  notes: string;
  role_id: number | null;
  role_slug: string;
  role_name_bn: string;
  role_name_en: string;
  total_contribution_poisha: number;
  created_at: string;
}

export interface CategoryItem {
  id: number;
  code: string;
  name_bn: string;
  name_en: string;
  kind: 'income' | 'expense';
  is_active: number;
}

export interface BankAccountItem {
  id: number;
  account_code: string;
  bank_name: string;
  branch_name: string;
  account_holder: string;
  account_number: string;
  account_number_masked: string;
  opening_balance_poisha: number;
  current_balance_poisha: number;
  status: 'active' | 'inactive' | 'closed';
}

export interface ProjectItem {
  id: number;
  project_code: string;
  name: string;
  description: string;
  estimated_budget_poisha: number;
  approved_budget_poisha: number;
  actual_expense_poisha: number;
  start_date: string;
  completion_date: string;
  status: 'planned' | 'in_progress' | 'completed' | 'on_hold' | 'cancelled';
  responsible_member_id: number | null;
  responsible_name: string | null;
}

export interface TransactionItem {
  id: number;
  transaction_code: string;
  tx_date: string;
  tx_type: string;
  entry_kind: 'income' | 'expense' | 'transfer' | 'reversal';
  amount_poisha: number;
  category_id: number | null;
  category_name_bn?: string;
  category_name_en?: string;
  member_id: number | null;
  member_name?: string;
  member_code?: string;
  bank_account_id: number | null;
  bank_name?: string;
  target_bank_account_id: number | null;
  target_bank_name?: string;
  project_id: number | null;
  project_name?: string;
  reversed_transaction_id: number | null;
  description: string;
  receipt_name: string;
  receipt_data_url: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  submitted_by: number;
  submitted_by_name?: string;
  approved_by: number | null;
  approved_by_name?: string;
  approved_at: string | null;
  rejection_reason: string;
  created_at: string;
}

export interface FundSummary {
  totalApprovedIncomePoisha: number;
  totalApprovedExpensePoisha: number;
  netOperatingBalancePoisha: number;
  totalOpeningBankBalancePoisha: number;
  totalAvailableFundPoisha: number;
  totalBankBalancePoisha: number;
  cashInHandPoisha: number;
  pendingCount: number;
  pendingIncomePoisha: number;
  pendingExpensePoisha: number;
}

export interface AuditLogItem {
  id: number;
  actor_member_id: number | null;
  actor_name: string;
  action: string;
  entity_type: string;
  record_id: string;
  previous_value: string | null;
  new_value: string | null;
  ip_address: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  is_read: number;
  created_at: string;
}

export interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  priority: 'normal' | 'important' | 'urgent';
  author_name: string;
  created_at: string;
}
