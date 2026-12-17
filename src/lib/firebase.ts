import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { OrganizationSettings } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const firebaseAuth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export const firebaseProjectInfo = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, error: 'Firebase client is offline' };
    }
    return { ok: true };
  }
}

void testFirestoreConnection();

export function subscribeFirebaseAuth(cb: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(firebaseAuth, cb);
}

export async function signInWithGoogleFirebase(): Promise<FirebaseUser> {
  const cred = await signInWithPopup(firebaseAuth, googleProvider);
  return cred.user;
}

export async function signOutGoogleFirebase(): Promise<void> {
  await signOut(firebaseAuth);
}

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function sanitizeImageForFirestore(val: unknown): string {
  const str = clampStr(val, 450000);
  if (!str) return '';
  if (
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(str) ||
    str.startsWith('https://') ||
    (str.startsWith('/') && !str.startsWith('//'))
  ) {
    return str;
  }
  return '';
}

function sanitizeCodeId(raw: unknown, fallback: string): string {
  const clean = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .slice(0, 40);
  return clean.length >= 3 ? clean : fallback;
}

export async function syncBrandingToFirestore(settings: OrganizationSettings): Promise<void> {
  const uid = firebaseAuth.currentUser?.uid;
  if (!uid) throw new Error('Google sign-in required for Firestore sync');
  const docPath = 'organization_branding/main';
  const ref = doc(db, 'organization_branding', 'main');

  try {
    const existingSnap = await getDoc(ref);
    const basePayload = {
      orgNameBn: clampStr(settings.org_name_bn, 200) || 'বন্ধুত্বের বন্ধন যুব সংঘ',
      orgNameEn: clampStr(settings.org_name_en, 200) || 'Bondhutter-Bondhon',
      orgType: clampStr(settings.org_type, 200),
      logoUrl: sanitizeImageForFirestore(settings.logo_url),
      address: clampStr(settings.address, 500),
      phone: clampStr(settings.phone, 60),
      email: clampStr(settings.email, 200),
      establishmentYear: Math.min(2100, Math.max(1900, Math.trunc(Number(settings.establishment_year) || 2023))),
      financialYearStartMonth: Math.min(12, Math.max(1, Math.trunc(Number(settings.financial_year_start_month) || 1))),
      monthlyContributionPoisha: Math.max(0, Math.trunc(Number(settings.monthly_contribution_poisha) || 0)),
      initialDepositPoisha: Math.max(0, Math.trunc(Number(settings.initial_deposit_poisha) || 0)),
      membershipRules: clampStr(settings.membership_rules, 2000),
      contributionRules: clampStr(settings.contribution_rules, 2000),
      allowSelfApproval: Boolean(settings.allow_self_approval),
      defaultLanguage: settings.default_language === 'en' ? 'en' : 'bn',
      defaultTheme: settings.default_theme === 'dark' ? 'dark' : 'light',
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await setDoc(
        ref,
        {
          ...basePayload,
          createdAt: existingSnap.data().createdAt || serverTimestamp(),
        },
        { merge: false }
      );
    } else {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function fetchBrandingFromFirestore(): Promise<Partial<OrganizationSettings> | null> {
  if (!firebaseAuth.currentUser) return null;
  const docPath = 'organization_branding/main';
  try {
    const snap = await getDoc(doc(db, 'organization_branding', 'main'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      org_name_bn: String(d.orgNameBn || ''),
      org_name_en: String(d.orgNameEn || ''),
      org_type: String(d.orgType || ''),
      logo_url: String(d.logoUrl || ''),
      address: String(d.address || ''),
      phone: String(d.phone || ''),
      email: String(d.email || ''),
      establishment_year: Number(d.establishmentYear || 2023),
      financial_year_start_month: Number(d.financialYearStartMonth || 1),
      monthly_contribution_poisha: Number(d.monthlyContributionPoisha || 100000),
      initial_deposit_poisha: Number(d.initialDepositPoisha || 500000),
      membership_rules: String(d.membershipRules || ''),
      contribution_rules: String(d.contributionRules || ''),
      allow_self_approval: d.allowSelfApproval ? 1 : 0,
      default_language: d.defaultLanguage === 'en' ? 'en' : 'bn',
      default_theme: d.defaultTheme === 'dark' ? 'dark' : 'light',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export interface BackupExportPayload {
  organizationSettings: OrganizationSettings;
  members: Array<Record<string, unknown>>;
  bankAccounts: Array<Record<string, unknown>>;
  projects: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
}

export interface CloudBackupRecord {
  id: string;
  syncedByEmail: string;
  memberCount: number;
  transactionCount: number;
  projectCount: number;
  bankCount: number;
  totalAvailableFundPoisha: number;
}

export async function syncCooperativeSnapshotToFirestore(
  payload: BackupExportPayload,
  totalAvailableFundPoisha: number
): Promise<CloudBackupRecord> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('Google sign-in required to sync cooperative database to Firebase.');
  }
  const uid = user.uid;

  // 1. Sync organization branding & rules
  await syncBrandingToFirestore(payload.organizationSettings);

  // 2. Batch sync member public/private, projects, banks, transactions, and checkpoint
  const batch = writeBatch(db);
  let opCount = 0;
  const maxBatchOps = 380;

  for (const m of payload.members) {
    if (opCount >= maxBatchOps - 2) break;
    const id = `member_${String(m.id || '').replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const pubRef = doc(db, 'members_public', id);
    const privRef = doc(db, 'members_private', id);
    batch.set(pubRef, {
      memberCode: sanitizeCodeId(m.member_code, `MEM-${m.id}`),
      fullName: clampStr(m.full_name, 160) || 'Member',
      roleNameBn: clampStr(m.role_name_bn || 'সদস্য', 120),
      roleNameEn: clampStr(m.role_name_en || 'Member', 120),
      status: ['pending', 'active', 'suspended', 'resigned', 'expelled'].includes(String(m.status))
        ? String(m.status)
        : 'active',
      photoUrl: sanitizeImageForFirestore(m.photo_url),
      totalContributionPoisha: Math.max(0, Math.trunc(Number(m.total_contribution_poisha || 0))),
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(privRef, {
      mobile: clampStr(m.mobile, 40),
      email: clampStr(m.email, 200),
      address: clampStr(m.address, 500),
      nomineeName: clampStr(m.nominee_name, 160),
      nomineeRelation: clampStr(m.nominee_relation, 80),
      nomineeMobile: clampStr(m.nominee_mobile, 40),
      nomineeNid: clampStr(m.nominee_nid, 60),
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 2;
  }

  for (const p of payload.projects) {
    if (opCount >= maxBatchOps) break;
    const id = `proj_${String(p.id || '').replace(/[^a-zA-Z0-9_-]/g, '')}`;
    batch.set(doc(db, 'projects', id), {
      projectCode: sanitizeCodeId(p.project_code, `PRJ-${p.id}`),
      name: clampStr(p.name, 200) || 'Project',
      description: clampStr(p.description, 1000),
      estimatedBudgetPoisha: Math.max(0, Math.trunc(Number(p.estimated_budget_poisha || 0))),
      approvedBudgetPoisha: Math.max(0, Math.trunc(Number(p.approved_budget_poisha || 0))),
      actualExpensePoisha: Math.max(0, Math.trunc(Number(p.actual_expense_poisha || 0))),
      status: ['planned', 'in_progress', 'completed', 'on_hold', 'cancelled'].includes(String(p.status))
        ? String(p.status)
        : 'planned',
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 1;
  }

  for (const b of payload.bankAccounts) {
    if (opCount >= maxBatchOps) break;
    const id = `bank_${String(b.id || '').replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const acctNum = String(b.account_number || '');
    const masked =
      String(b.account_number_masked || '') ||
      (acctNum.length > 4 ? `••••${acctNum.slice(-4)}` : '••••');
    batch.set(doc(db, 'bank_accounts', id), {
      accountCode: sanitizeCodeId(b.account_code, `BNK-${b.id}`),
      bankName: clampStr(b.bank_name, 160) || 'Bank',
      branchName: clampStr(b.branch_name, 160),
      accountNumberMasked: clampStr(masked, 40) || '••••',
      currentBalancePoisha: Math.trunc(Number(b.current_balance_poisha ?? b.opening_balance_poisha ?? 0)),
      status: ['active', 'inactive', 'closed'].includes(String(b.status)) ? String(b.status) : 'active',
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 1;
  }

  for (const tx of payload.transactions.slice(-150)) {
    if (opCount >= maxBatchOps) break;
    const id = `tx_${String(tx.id || '').replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const txDateRaw = String(tx.tx_date || '');
    const txDate = /^\d{4}-\d{2}-\d{2}$/.test(txDateRaw) ? txDateRaw : new Date().toISOString().slice(0, 10);
    batch.set(doc(db, 'transactions', id), {
      transactionCode: sanitizeCodeId(tx.transaction_code, `TX-${tx.id}`),
      txDate,
      txType: [
        'member_contribution',
        'initial_deposit',
        'monthly_contribution',
        'donation',
        'other_income',
        'expense',
        'bank_deposit',
        'bank_withdrawal',
        'bank_transfer',
        'reversal',
      ].includes(String(tx.tx_type))
        ? String(tx.tx_type)
        : 'other_income',
      entryKind: ['income', 'expense', 'transfer', 'reversal'].includes(String(tx.entry_kind))
        ? String(tx.entry_kind)
        : 'income',
      amountPoisha: Math.max(1, Math.trunc(Number(tx.amount_poisha || 1))),
      description: clampStr(tx.description, 500) || 'Transaction',
      status: ['pending', 'approved', 'rejected', 'cancelled'].includes(String(tx.status))
        ? String(tx.status)
        : 'pending',
      submittedByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 1;
  }

  const backupId = `backup_${Date.now()}`;
  const summaryDoc: CloudBackupRecord = {
    id: backupId,
    syncedByEmail: clampStr(user.email || 'admin@bondhutter-bondhon.org', 200),
    memberCount: payload.members.length,
    transactionCount: payload.transactions.length,
    projectCount: payload.projects.length,
    bankCount: payload.bankAccounts.length,
    totalAvailableFundPoisha: Math.trunc(totalAvailableFundPoisha),
  };

  batch.set(doc(db, 'cloud_backups', backupId), {
    syncedByEmail: summaryDoc.syncedByEmail,
    syncedByUid: uid,
    memberCount: summaryDoc.memberCount,
    transactionCount: summaryDoc.transactionCount,
    projectCount: summaryDoc.projectCount,
    bankCount: summaryDoc.bankCount,
    totalAvailableFundPoisha: summaryDoc.totalAvailableFundPoisha,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return summaryDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'cloud_backups');
  }
}

export async function listRecentCloudBackups(): Promise<CloudBackupRecord[]> {
  if (!firebaseAuth.currentUser) return [];
  const path = 'cloud_backups';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        syncedByEmail: String(data.syncedByEmail || ''),
        memberCount: Number(data.memberCount || 0),
        transactionCount: Number(data.transactionCount || 0),
        projectCount: Number(data.projectCount || 0),
        bankCount: Number(data.bankCount || 0),
        totalAvailableFundPoisha: Number(data.totalAvailableFundPoisha || 0),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
