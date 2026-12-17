import React, { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  CloudUpload,
  Copy,
  Database,
  Download,
  ImagePlus,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ServerCog,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  fetchBrandingFromFirestore,
  firebaseProjectInfo,
  listRecentCloudBackups,
  signInWithGoogleFirebase,
  signOutGoogleFirebase,
  subscribeFirebaseAuth,
  syncBrandingToFirestore,
  syncCooperativeSnapshotToFirestore,
  type BackupExportPayload,
  type CloudBackupRecord,
} from '../lib/firebase';
import { compressBrandLogo } from '../lib/image';
import { formatBDT, t } from '../i18n';
import type {
  AuthUser,
  CategoryItem,
  FundSummary,
  Language,
  OrganizationSettings,
  PermissionItem,
  RoleItem,
  ThemeMode,
} from '../types';
import { OrgLogo } from './OrgLogo';

interface SettingsAndRolesViewProps {
  user: AuthUser;
  settings: OrganizationSettings;
  lang: Language;
  onSettingsUpdated: (next: OrganizationSettings) => void;
  onSessionRotated?: (token: string, nextUser: AuthUser) => void;
  onForceLogout?: () => void;
}

export const SettingsAndRolesView: React.FC<SettingsAndRolesViewProps> = ({
  user,
  settings,
  lang,
  onSettingsUpdated,
  onSessionRotated,
  onForceLogout,
}) => {
  const labels = t(lang);
  const canManageSettings = user.isAdmin || user.permissions.includes('manage_settings');
  const canManageRoles = user.isAdmin || user.permissions.includes('manage_roles');

  const [tab, setTab] = useState<'org' | 'roles' | 'categories' | 'security' | 'environment'>(
    canManageSettings ? 'org' : 'security'
  );
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Org settings state
  const [orgNameBn, setOrgNameBn] = useState(settings.org_name_bn);
  const [orgNameEn, setOrgNameEn] = useState(settings.org_name_en);
  const [orgType, setOrgType] = useState(settings.org_type);
  const [logoUrl, setLogoUrl] = useState(settings.logo_url || '');
  const [address, setAddress] = useState(settings.address || '');
  const [phone, setPhone] = useState(settings.phone || '');
  const [email, setEmail] = useState(settings.email || '');
  const [establishmentYear, setEstablishmentYear] = useState(String(settings.establishment_year));
  const [financialMonth, setFinancialMonth] = useState(String(settings.financial_year_start_month));
  const [monthlyAmount, setMonthlyAmount] = useState(String(settings.monthly_contribution_poisha / 100));
  const [initialAmount, setInitialAmount] = useState(String(settings.initial_deposit_poisha / 100));
  const [membershipRules, setMembershipRules] = useState(settings.membership_rules || '');
  const [contributionRules, setContributionRules] = useState(settings.contribution_rules || '');
  const [allowSelfApproval, setAllowSelfApproval] = useState(settings.allow_self_approval === 1);
  const [defaultLanguage, setDefaultLanguage] = useState<Language>(settings.default_language);
  const [defaultTheme, setDefaultTheme] = useState<ThemeMode>(settings.default_theme);
  const [savingOrg, setSavingOrg] = useState(false);

  // Sync form state whenever parent settings prop refreshes
  useEffect(() => {
    setOrgNameBn(settings.org_name_bn);
    setOrgNameEn(settings.org_name_en);
    setOrgType(settings.org_type);
    setLogoUrl(settings.logo_url || '');
    setAddress(settings.address || '');
    setPhone(settings.phone || '');
    setEmail(settings.email || '');
    setEstablishmentYear(String(settings.establishment_year));
    setFinancialMonth(String(settings.financial_year_start_month));
    setMonthlyAmount(String(settings.monthly_contribution_poisha / 100));
    setInitialAmount(String(settings.initial_deposit_poisha / 100));
    setMembershipRules(settings.membership_rules || '');
    setContributionRules(settings.contribution_rules || '');
    setAllowSelfApproval(settings.allow_self_approval === 1);
    setDefaultLanguage(settings.default_language);
    setDefaultTheme(settings.default_theme);
  }, [settings]);

  // Roles & Permissions
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [selectedRole, setSelectedRole] = useState<RoleItem | null>(null);
  const [newRoleBn, setNewRoleBn] = useState('');
  const [newRoleEn, setNewRoleEn] = useState('');

  // Categories
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [catBn, setCatBn] = useState('');
  const [catEn, setCatEn] = useState('');
  const [catKind, setCatKind] = useState<'income' | 'expense'>('expense');

  // Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Google Firebase Cloud Sync State
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [fbSyncing, setFbSyncing] = useState(false);
  const [cloudBackups, setCloudBackups] = useState<CloudBackupRecord[]>([]);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((u) => {
      setFbUser(u);
      if (u && canManageSettings) {
        listRecentCloudBackups()
          .then(setCloudBackups)
          .catch(() => {});
      } else {
        setCloudBackups([]);
      }
    });
    return unsub;
  }, [canManageSettings]);

  const loadRolesAndCategories = async () => {
    try {
      const [rRes, cRes] = await Promise.all([
        apiRequest<{ roles: RoleItem[]; permissions: PermissionItem[] }>('/api/roles'),
        apiRequest<{ categories: CategoryItem[] }>('/api/categories'),
      ]);
      setRoles(rRes.roles);
      setPermissions(rRes.permissions);
      setCategories(cRes.categories);
      if (rRes.roles.length > 0 && !selectedRole) {
        setSelectedRole(rRes.roles[0]);
      } else if (selectedRole) {
        const refreshed = rRes.roles.find((r) => r.id === selectedRole.id);
        if (refreshed) setSelectedRole(refreshed);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // Environment Status (server-checked, never exposes raw secrets)
  const [envStatus, setEnvStatus] = useState<{
    activeStorage: string;
    firebaseConfigured: boolean;
    firebaseProjectId: string;
    firestoreDatabaseId: string;
    supabaseConfigured: boolean;
    migrationFiles: string[];
    variables: Array<{
      key: string;
      scope: 'server' | 'client';
      isConfigured: boolean;
      required: boolean;
      titleBn: string;
      titleEn: string;
      descBn: string;
      descEn: string;
    }>;
  } | null>(null);
  const [envLoading, setEnvLoading] = useState(false);

  const loadEnvStatus = async () => {
    if (!canManageSettings) return;
    setEnvLoading(true);
    try {
      const res = await apiRequest<NonNullable<typeof envStatus>>('/api/settings/environment');
      setEnvStatus(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnvLoading(false);
    }
  };

  useEffect(() => {
    loadRolesAndCategories();
    loadEnvStatus();
  }, []);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const compressed = await compressBrandLogo(file);
      setLogoUrl(compressed);
      setNotice(
        lang === 'bn'
          ? 'লোগো প্রস্তুত হয়েছে — পরিবর্তন স্থায়ী করতে নিচে সংরক্ষণ করুন বাটনে ক্লিক করুন।'
          : 'Logo ready — click Save below to apply across the organization.'
      );
    } catch (err) {
      const code = (err as Error).message;
      if (code === 'UNSUPPORTED_IMAGE_TYPE') {
        setError(lang === 'bn' ? 'শুধুমাত্র PNG, JPG বা WEBP লোগো অনুমোদিত।' : 'Only PNG, JPG, or WEBP logos are allowed.');
      } else if (code === 'IMAGE_TOO_LARGE') {
        setError(lang === 'bn' ? 'লোগো ফাইলের আকার ১৫ MB-এর কম হতে হবে।' : 'Logo file must be under 15MB.');
      } else {
        setError(lang === 'bn' ? 'লোগো প্রক্রিয়াকরণ করা যায়নি।' : 'Could not process logo image.');
      }
    }
  };

  const handleSaveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingOrg(true);
    try {
      const res = await apiRequest<{ settings: OrganizationSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          orgNameBn,
          orgNameEn,
          orgType,
          logoUrl,
          address,
          phone,
          email,
          establishmentYear: Number(establishmentYear),
          financialYearStartMonth: Number(financialMonth),
          monthlyContributionAmount: Number(monthlyAmount),
          initialDepositAmount: Number(initialAmount),
          membershipRules,
          contributionRules,
          allowSelfApproval,
          defaultLanguage,
          defaultTheme,
        }),
      });
      onSettingsUpdated(res.settings);

      let syncedCloud = false;
      if (fbUser) {
        try {
          await syncBrandingToFirestore(res.settings);
          syncedCloud = true;
        } catch {
          // SQLite save succeeded; cloud sync failure surfaced softly if needed
        }
      }

      setNotice(
        syncedCloud
          ? lang === 'bn'
            ? 'সংগঠনের ব্র্যান্ডিং, লোগো ও তথ্য সংরক্ষিত এবং Google Firestore-এ সিঙ্ক হয়েছে।'
            : 'Organization branding, logo, and settings saved & synced to Google Firestore.'
          : lang === 'bn'
          ? 'সংগঠনের লোগো ও তথ্য সফলভাবে হালনাগাদ হয়েছে।'
          : 'Organization logo and settings updated successfully.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingOrg(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/roles', {
        method: 'POST',
        body: JSON.stringify({ nameBn: newRoleBn, nameEn: newRoleEn, permissionIds: [1] }),
      });
      setNewRoleBn('');
      setNewRoleEn('');
      setNotice(lang === 'bn' ? 'নতুন পদবি তৈরি হয়েছে।' : 'New position created.');
      await loadRolesAndCategories();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleRolePerm = async (role: RoleItem, permId: number) => {
    if (role.is_admin === 1) return;
    const exists = role.permissionIds.includes(permId);
    const nextIds = exists
      ? role.permissionIds.filter((id) => id !== permId)
      : [...role.permissionIds, permId];
    try {
      await apiRequest(`/api/roles/${role.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nameBn: role.name_bn,
          nameEn: role.name_en,
          permissionIds: nextIds,
        }),
      });
      await loadRolesAndCategories();
      setNotice(lang === 'bn' ? 'অনুমতি হালনাগাদ হয়েছে।' : 'Role permissions updated.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRenameRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRole) return;
    try {
      await apiRequest(`/api/roles/${selectedRole.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nameBn: selectedRole.name_bn,
          nameEn: selectedRole.name_en,
          permissionIds: selectedRole.permissionIds,
        }),
      });
      await loadRolesAndCategories();
      setNotice(lang === 'bn' ? 'পদবির নাম সংরক্ষিত হয়েছে।' : 'Position renamed.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ nameBn: catBn, nameEn: catEn, kind: catKind }),
      });
      setCatBn('');
      setCatEn('');
      await loadRolesAndCategories();
      setNotice(lang === 'bn' ? 'নতুন খাত যুক্ত হয়েছে।' : 'Category added.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ ok: boolean; token?: string; user?: AuthUser }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (res.token && res.user && onSessionRotated) {
        onSessionRotated(res.token, res.user);
      }
      setCurrentPassword('');
      setNewPassword('');
      setNotice(
        lang === 'bn'
          ? 'আপনার পাসওয়ার্ড পরিবর্তিত হয়েছে এবং পূর্বের সব সেশন বাতিল করা হয়েছে।'
          : 'Password updated and all prior sessions invalidated.'
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRevokeAllSessions = async () => {
    setError('');
    try {
      await apiRequest('/api/auth/logout-all', { method: 'POST', body: JSON.stringify({}) });
      onForceLogout?.();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBackupExport = async () => {
    try {
      const payload = await apiRequest<Record<string, unknown>>('/api/backup/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bondhutter-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleGoogleConnect = async () => {
    setError('');
    setNotice('');
    try {
      const u = await signInWithGoogleFirebase();
      setNotice(
        lang === 'bn'
          ? `Google অ্যাকাউন্ট (${u.email}) সফলভাবে Firebase ক্লাউডের সাথে সংযুক্ত হয়েছে।`
          : `Connected Google account (${u.email}) to Firebase Cloud.`
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleGoogleDisconnect = async () => {
    await signOutGoogleFirebase();
    setNotice(lang === 'bn' ? 'Google ক্লাউড সেশন বিচ্ছিন্ন করা হয়েছে।' : 'Disconnected from Google Cloud.');
  };

  const handleSyncToGoogleCloud = async () => {
    setError('');
    setNotice('');
    setFbSyncing(true);
    try {
      const [exportData, dashData] = await Promise.all([
        apiRequest<BackupExportPayload>('/api/backup/export'),
        apiRequest<{ financialSummary: FundSummary | null }>('/api/dashboard'),
      ]);
      const fundPoisha = dashData.financialSummary?.totalAvailableFundPoisha || 0;
      const saved = await syncCooperativeSnapshotToFirestore(exportData, fundPoisha);
      const latestList = await listRecentCloudBackups();
      setCloudBackups(latestList);
      setNotice(
        lang === 'bn'
          ? `Google Firestore-এ সফলভাবে সিঙ্ক হয়েছে (${saved.memberCount} সদস্য, ${saved.transactionCount} লেনদেন, ${saved.projectCount} প্রকল্প)।`
          : `Synced to Google Firestore (${saved.memberCount} members, ${saved.transactionCount} transactions, ${saved.projectCount} projects).`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setFbSyncing(false);
    }
  };

  const handleRestoreBrandingFromCloud = async () => {
    setError('');
    setNotice('');
    setFbSyncing(true);
    try {
      const cloudBranding = await fetchBrandingFromFirestore();
      if (!cloudBranding) {
        setError(lang === 'bn' ? 'Google Firestore-এ সংরক্ষিত কোনো ব্র্যান্ডিং পাওয়া যায়নি।' : 'No saved branding found in Firestore.');
        return;
      }
      const res = await apiRequest<{ settings: OrganizationSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          orgNameBn: cloudBranding.org_name_bn,
          orgNameEn: cloudBranding.org_name_en,
          orgType: cloudBranding.org_type,
          logoUrl: cloudBranding.logo_url,
          address: cloudBranding.address,
          phone: cloudBranding.phone,
          email: cloudBranding.email,
          establishmentYear: cloudBranding.establishment_year,
          financialYearStartMonth: cloudBranding.financial_year_start_month,
          monthlyContributionAmount: Number(cloudBranding.monthly_contribution_poisha || 100000) / 100,
          initialDepositAmount: Number(cloudBranding.initial_deposit_poisha || 500000) / 100,
          membershipRules: cloudBranding.membership_rules,
          contributionRules: cloudBranding.contribution_rules,
          allowSelfApproval: cloudBranding.allow_self_approval === 1,
          defaultLanguage: cloudBranding.default_language,
          defaultTheme: cloudBranding.default_theme,
        }),
      });
      onSettingsUpdated(res.settings);
      setNotice(
        lang === 'bn'
          ? 'Google Firestore থেকে প্রতিষ্ঠানের লোগো ও তথ্য পুনরুদ্ধার করা হয়েছে।'
          : 'Restored organization branding & logo from Google Firestore.'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setFbSyncing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">{labels.navSettings}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {lang === 'bn'
            ? 'সংগঠনের ব্র্যান্ডিং ও লোগো, নীতিমালা, পদবিভিত্তিক অনুমতি, Google Firebase ক্লাউড ও নিরাপত্তা'
            : 'Organization branding & logo, rules, dynamic RBAC permissions, Google Firebase Cloud, and security'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {canManageSettings && (
          <button
            type="button"
            onClick={() => setTab('org')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'org' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 inline mr-1" />
            {lang === 'bn' ? 'ব্র্যান্ডিং ও সংগঠন' : 'Branding & Org'}
          </button>
        )}
        {canManageRoles && (
          <button
            type="button"
            onClick={() => setTab('roles')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'roles' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Shield className="w-3.5 h-3.5 inline mr-1" />
            {lang === 'bn' ? 'পদবি ও অনুমতি' : 'Roles & RBAC'}
          </button>
        )}
        {canManageSettings && (
          <button
            type="button"
            onClick={() => setTab('categories')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'categories' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'bn' ? 'আয়-ব্যয় খাত' : 'Categories'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('security')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
            tab === 'security' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5 inline mr-1" />
          {lang === 'bn' ? 'নিরাপত্তা ও Google ক্লাউড' : 'Security & Cloud'}
        </button>
        {canManageSettings && (
          <button
            type="button"
            onClick={() => {
              setTab('environment');
              loadEnvStatus();
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'environment' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ServerCog className="w-3.5 h-3.5 inline mr-1" />
            {lang === 'bn' ? 'এনভায়রনমেন্ট কী সেটআপ' : 'Environment Setup'}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {tab === 'org' && canManageSettings && (
        <form
          onSubmit={handleSaveOrgSettings}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          {/* Prominent Organization Logo & Branding Preview Card */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center gap-4">
            <OrgLogo logoUrl={logoUrl} orgName={orgNameBn || settings.org_name_bn} size="lg" />
            <div className="flex-1 space-y-2 min-w-0">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {lang === 'bn' ? 'প্রতিষ্ঠানের লোগো ও ব্র্যান্ডিং' : 'Organization Logo & Branding'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'হেডার, লগইন পেজ, ও প্রিন্টেড রিপোর্টে এই লোগো এবং প্রতিষ্ঠানের নাম দেখাবে (PNG/JPG/WEBP)।'
                    : 'Displayed across navigation, sign-in, and A4 reports (PNG, JPG, or WEBP).'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'লোগো আপলোড করুন' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoUrl('')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'লোগো সরান' : 'Remove Logo'}</span>
                  </button>
                )}
              </div>
              <input
                type="url"
                value={logoUrl.startsWith('data:') ? '' : logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder={lang === 'bn' ? 'অথবা লোগোর সরাসরি URL (https://...) দিন' : 'Or paste logo image URL (https://...)'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'সংগঠনের নাম (বাংলা)' : 'Organization Name (Bangla)'}
              </label>
              <input
                type="text"
                required
                value={orgNameBn}
                onChange={(e) => setOrgNameBn(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'সংগঠনের নাম (ইংরেজি)' : 'Organization Name (English)'}
              </label>
              <input
                type="text"
                required
                value={orgNameEn}
                onChange={(e) => setOrgNameEn(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'সংগঠনের ধরন' : 'Type'}</label>
              <input
                type="text"
                value={orgType}
                onChange={(e) => setOrgType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'ফোন' : 'Phone'}</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'ইমেইল' : 'Email'}</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'ঠিকানা' : 'Address'}</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'প্রতিষ্ঠা সাল' : 'Est. Year'}</label>
              <input
                type="number"
                value={establishmentYear}
                onChange={(e) => setEstablishmentYear(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'অর্থবছর শুরুর মাস' : 'FY Start Month'}
              </label>
              <input
                type="number"
                min="1"
                max="12"
                value={financialMonth}
                onChange={(e) => setFinancialMonth(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'নির্ধারিত মাসিক সঞ্চয় (৳)' : 'Monthly Contribution Rule (BDT)'}
              </label>
              <input
                type="number"
                step="0.01"
                value={monthlyAmount}
                onChange={(e) => setMonthlyAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'প্রাথমিক সদস্যপদ জমা (৳)' : 'Initial Deposit Rule (BDT)'}
              </label>
              <input
                type="number"
                step="0.01"
                value={initialAmount}
                onChange={(e) => setInitialAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'সদস্যপদের নিয়মাবলি' : 'Membership Rules'}
              </label>
              <textarea
                rows={2}
                value={membershipRules}
                onChange={(e) => setMembershipRules(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {lang === 'bn' ? 'চাঁদা ও সঞ্চয় নীতিমালা' : 'Contribution Rules'}
              </label>
              <textarea
                rows={2}
                value={contributionRules}
                onChange={(e) => setContributionRules(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'ডিফল্ট ভাষা' : 'Default Language'}</label>
              <select
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value as Language)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{lang === 'bn' ? 'ডিফল্ট থিম' : 'Default Theme'}</label>
              <select
                value={defaultTheme}
                onChange={(e) => setDefaultTheme(e.target.value as ThemeMode)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
            <input
              type="checkbox"
              checked={allowSelfApproval}
              onChange={(e) => setAllowSelfApproval(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>
              {lang === 'bn'
                ? 'দাখিলকারীকে নিজের লেনদেন নিজেই অনুমোদনের অনুমতি দিন (নিরাপত্তার স্বার্থে বন্ধ রাখাই উত্তম)'
                : 'Allow approvers to approve their own submitted transactions (recommended OFF)'}
            </span>
          </label>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingOrg}
              className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {savingOrg ? '...' : labels.save}
            </button>
          </div>
        </form>
      )}

      {tab === 'roles' && canManageRoles && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                {lang === 'bn' ? 'সাংগঠনিক পদবি তালিকা' : 'Positions'}
              </h3>
              {roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRole(r)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer ${
                    selectedRole?.id === r.id
                      ? 'bg-teal-700 text-white'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <span>{lang === 'bn' ? r.name_bn : r.name_en}</span>
                  <span className="opacity-75 text-[11px]">
                    {r.is_admin === 1 ? 'Admin' : `${r.permissionIds.length}`}
                  </span>
                </button>
              ))}
            </div>

            <form
              onSubmit={handleCreateRole}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন পদবি তৈরি করুন' : 'Create New Position'}</span>
              </h4>
              <input
                type="text"
                required
                value={newRoleBn}
                onChange={(e) => setNewRoleBn(e.target.value)}
                placeholder={lang === 'bn' ? 'পদবির নাম (বাংলা)' : 'Position Name (Bangla)'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                value={newRoleEn}
                onChange={(e) => setNewRoleEn(e.target.value)}
                placeholder={lang === 'bn' ? 'পদবির নাম (ইংরেজি)' : 'Position Name (English)'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {lang === 'bn' ? 'পদবি যোগ করুন' : 'Add Position'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            {selectedRole ? (
              <div className="space-y-5">
                <form onSubmit={handleRenameRole} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <label className="block text-[11px] font-medium mb-1">
                      {lang === 'bn' ? 'বাংলা নাম' : 'Bangla Name'}
                    </label>
                    <input
                      type="text"
                      value={selectedRole.name_bn}
                      onChange={(e) => setSelectedRole({ ...selectedRole, name_bn: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">
                      {lang === 'bn' ? 'ইংরেজি নাম' : 'English Name'}
                    </label>
                    <input
                      type="text"
                      value={selectedRole.name_en}
                      onChange={(e) => setSelectedRole({ ...selectedRole, name_en: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {lang === 'bn' ? 'নাম সংরক্ষণ' : 'Save Name'}
                  </button>
                </form>

                {selectedRole.is_admin === 1 ? (
                  <p className="text-xs text-teal-700 dark:text-teal-400">
                    {lang === 'bn'
                      ? 'এই পদবিতে স্বয়ংক্রিয়ভাবে সকল প্রশাসনিক অনুমতি রয়েছে।'
                      : 'This administrator role automatically holds full system permissions.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {permissions.map((perm) => {
                      const checked = selectedRole.permissionIds.includes(perm.id);
                      return (
                        <label
                          key={perm.id}
                          className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleRolePerm(selectedRole, perm.id)}
                          />
                          <div>
                            <div className="text-xs font-medium text-slate-900 dark:text-white">
                              {lang === 'bn' ? perm.name_bn : perm.name_en}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">{perm.code}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {tab === 'categories' && canManageSettings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-bold mb-3">{lang === 'bn' ? 'নতুন আয়/ব্যয় খাত যোগ' : 'Add Category'}</h3>
            <form onSubmit={handleAddCategory} className="space-y-3">
              <select
                value={catKind}
                onChange={(e) => setCatKind(e.target.value as 'income' | 'expense')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="expense">{lang === 'bn' ? 'ব্যয়ের খাত' : 'Expense Category'}</option>
                <option value="income">{lang === 'bn' ? 'আয়ের খাত' : 'Income Category'}</option>
              </select>
              <input
                type="text"
                required
                value={catBn}
                onChange={(e) => setCatBn(e.target.value)}
                placeholder={lang === 'bn' ? 'বাংলা নাম *' : 'Bangla Name *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={catEn}
                onChange={(e) => setCatEn(e.target.value)}
                placeholder={lang === 'bn' ? 'ইংরেজি নাম *' : 'English Name *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {labels.save}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-bold mb-3">{lang === 'bn' ? 'সক্রিয় খাতসমূহ' : 'Configured Categories'}</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {categories.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between">
                  <div>
                    <span className="font-medium text-slate-900 dark:text-white">{c.name_bn}</span>
                    <span className="text-slate-400"> · {c.name_en}</span>
                  </div>
                  <span className={c.kind === 'income' ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                    {c.kind === 'income' ? (lang === 'bn' ? 'আয়' : 'Income') : lang === 'bn' ? 'ব্যয়' : 'Expense'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <form onSubmit={handleChangeOwnPassword} className="space-y-3">
                <h3 className="text-sm font-bold">{lang === 'bn' ? 'নিজের পাসওয়ার্ড পরিবর্তন করুন' : 'Change Your Password'}</h3>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={lang === 'bn' ? 'বর্তমান পাসওয়ার্ড' : 'Current Password'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={lang === 'bn' ? 'নতুন পাসওয়ার্ড (ন্যূনতম ৮ অক্ষর)' : 'New Password (min 8 chars)'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {lang === 'bn' ? 'পাসওয়ার্ড হালনাগাদ করুন' : 'Update Password'}
                </button>
              </form>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'সন্দেহজনক লগইন দেখলে সকল ডিভাইসের সেশন সাথে সাথে বাতিল করুন।'
                    : 'Immediately invalidate all active sessions across devices.'}
                </div>
                <button
                  type="button"
                  onClick={handleRevokeAllSessions}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'সব সেশন বাতিল' : 'Revoke All Sessions'}</span>
                </button>
              </div>
            </div>

            {/* Active Security Safeguards Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>{lang === 'bn' ? 'সক্রিয় সাইবার নিরাপত্তা সুরক্ষা' : 'Verified System Security Protections'}</span>
              </h3>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'bn'
                      ? 'ব্রুট-ফোর্স প্রতিরোধে লগইন ও পাসওয়ার্ড পরিবর্তনে রেট-লিমিটিং সক্রিয়।'
                      : 'Sliding-window rate limiting blocks brute-force login & password attempts.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'bn'
                      ? 'সেশন টোকেন ব্রাউজার স্টোরেজে না রেখে সার্ভার-ভিত্তিক রিভোকেশন ও scrypt হ্যাশিংয়ে সুরক্ষিত।'
                      : 'Tokens stay in memory with server-side revocation & scrypt password hashing.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'bn'
                      ? 'অনুমোদিত লেনদেন ও অডিট লগ ডাটাবেজ ট্রিগারে অপরিবর্তনীয় এবং Firestore Rules দ্বারা সুরক্ষিত।'
                      : 'Approved ledger & audit logs are DB-immutable and protected by Firestore Rules.'}
                  </span>
                </li>
              </ul>
            </div>
          </div>

          {canManageSettings && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                    <Cloud className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>
                      {lang === 'bn'
                        ? 'Google Firebase Firestore ক্লাউড ডাটাবেজ ও সিঙ্ক'
                        : 'Google Firebase Firestore Cloud Database & Sync'}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {lang === 'bn'
                      ? `প্রজেক্ট: ${firebaseProjectInfo.projectId} · ডাটাবেজ: ${firebaseProjectInfo.firestoreDatabaseId}`
                      : `Project: ${firebaseProjectInfo.projectId} · DB: ${firebaseProjectInfo.firestoreDatabaseId}`}
                  </p>
                </div>

                {fbUser ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      {fbUser.email}
                    </span>
                    <button
                      type="button"
                      onClick={handleGoogleDisconnect}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {lang === 'bn' ? 'Google সাইন-আউট' : 'Disconnect Google'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleGoogleConnect}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'Google দিয়ে ক্লাউড সংযুক্ত করুন' : 'Connect Google Account'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {fbUser && (
                  <>
                    <button
                      type="button"
                      disabled={fbSyncing}
                      onClick={handleSyncToGoogleCloud}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      <CloudUpload className="w-3.5 h-3.5" />
                      <span>
                        {fbSyncing
                          ? lang === 'bn'
                            ? 'সিঙ্ক হচ্ছে...'
                            : 'Syncing...'
                          : lang === 'bn'
                          ? 'Google Firestore-এ সব ডাটা সেভ করুন'
                          : 'Sync All Data to Google Firestore'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={fbSyncing}
                      onClick={handleRestoreBrandingFromCloud}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ক্লাউড থেকে ব্র্যান্ডিং রিস্টোর' : 'Restore Branding from Cloud'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleBackupExport}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'অফলাইন JSON ব্যাকআপ ডাউনলোড' : 'Download Offline Backup (JSON)'}</span>
                </button>
              </div>

              {fbUser && cloudBackups.length > 0 && (
                <div className="pt-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    {lang === 'bn' ? 'সাম্প্রতিক Google Firestore সিঙ্ক ইতিহাস' : 'Recent Google Firestore Sync Checkpoints'}
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                    {cloudBackups.map((b) => (
                      <div key={b.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-slate-500">{b.id}</span>
                        <span>
                          {b.memberCount} {lang === 'bn' ? 'সদস্য' : 'members'} · {b.transactionCount}{' '}
                          {lang === 'bn' ? 'লেনদেন' : 'tx'} · {formatBDT(b.totalAvailableFundPoisha, lang)}
                        </span>
                        <span className="text-slate-500">{b.syncedByEmail}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'environment' && canManageSettings && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'bn'
                  ? 'ডাটাবেজ ক্লাউড ও এনভায়রনমেন্ট কী সেটআপ'
                  : 'Cloud Database & Environment Keys Setup'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {lang === 'bn'
                  ? 'Google Firebase Firestore ও Auth সরাসরি যুক্ত আছে। অতিরিক্ত প্রোডাকশন ভেরিয়েবল AI Studio Settings → Secrets বা Vercel Environment Variables থেকে সেট করুন।'
                  : 'Google Firebase Firestore & Auth are connected. Configure optional server/Supabase variables via AI Studio Settings → Secrets or Vercel Env Vars.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const template = [
                    'ADMIN_PASSWORD=',
                    'SESSION_SECRET=',
                    'VITE_SUPABASE_URL=',
                    'VITE_SUPABASE_ANON_KEY=',
                    'SUPABASE_SERVICE_ROLE_KEY=',
                  ].join('\n');
                  navigator.clipboard?.writeText(template);
                  setNotice(
                    lang === 'bn'
                      ? '.env টেমপ্লেট ক্লিপবোর্ডে কপি করা হয়েছে।'
                      : '.env template copied to clipboard.'
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? '.env টেমপ্লেট কপি' : 'Copy .env Template'}</span>
              </button>
              <button
                type="button"
                onClick={loadEnvStatus}
                disabled={envLoading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${envLoading ? 'animate-spin' : ''}`} />
                <span>{lang === 'bn' ? 'অবস্থা যাচাই' : 'Verify Status'}</span>
              </button>
            </div>
          </div>

          {envStatus && (
            <>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {lang === 'bn' ? 'সক্রিয় ডাটাবেজ:' : 'Active Storage:'}{' '}
                    <span className="font-mono text-teal-700 dark:text-teal-400">
                      {envStatus.activeStorage.toUpperCase()}
                    </span>
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    {envStatus.firebaseConfigured
                      ? `Google Firebase: ${envStatus.firebaseProjectId}`
                      : 'Firebase Pending'}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {lang === 'bn' ? 'Supabase:' : 'Supabase:'}{' '}
                    <span className={envStatus.supabaseConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                      {envStatus.supabaseConfigured
                        ? lang === 'bn'
                          ? 'প্রস্তুত'
                          : 'Configured'
                        : lang === 'bn'
                        ? 'ঐচ্ছিক'
                        : 'Optional'}
                    </span>
                  </span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {envStatus.variables.map((v) => (
                    <div key={v.key} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                            {v.key}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(v.key);
                              setNotice(`${v.key} copied`);
                            }}
                            title="Copy variable name"
                            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {v.scope === 'server' ? (lang === 'bn' ? 'সার্ভার সিক্রেট' : 'Server Secret') : lang === 'bn' ? 'পাবলিক ক্লায়েন্ট' : 'Public Client'}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {lang === 'bn' ? v.titleBn : v.titleEn}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {lang === 'bn' ? v.descBn : v.descEn}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {v.isConfigured ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{lang === 'bn' ? 'সেট করা আছে' : 'Configured'}</span>
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                            {lang === 'bn' ? 'সেট করা নেই' : 'Not Set'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
