import type { Language } from './types';

export function formatBDT(poisha: number | null | undefined, lang: Language = 'bn'): string {
  const val = Number(poisha || 0) / 100;
  const formatted = new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
  return `৳ ${formatted}`;
}

export function formatDateTime(iso: string | Date, lang: Language = 'bn'): string {
  try {
    const d = typeof iso === 'string' ? new Date(iso.includes('T') ? iso : `${iso}T00:00:00`) : iso;
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return String(iso);
  }
}

export function formatLiveClock(date: Date, lang: Language = 'bn'): string {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

const LABELS = {
  bn: {
    appTagline: 'সামাজিক সমবায় ও সঞ্চয় ব্যবস্থাপনা',
    navDashboard: 'ড্যাশবোর্ড',
    navMembers: 'সদস্য ব্যবস্থাপনা',
    navFinance: 'আর্থিক লেনদেন',
    navExpenses: 'ব্যয় ও অনুমোদন',
    navProjects: 'উন্নয়ন প্রকল্প',
    navBanks: 'ব্যাংক হিসাব',
    navReports: 'প্রতিবেদন',
    navAudit: 'অডিট ও বিজ্ঞপ্তি',
    navSettings: 'অ্যাডমিন সেটিংস',
    logout: 'লগআউট',
    save: 'সংরক্ষণ করুন',
    cancel: 'বাতিল',
    submit: 'জমা দিন',
    approve: 'অনুমোদন করুন',
    reject: 'প্রত্যাখ্যান করুন',
    reverse: 'রিভার্স এন্ট্রি',
    search: 'অনুসন্ধান করুন...',
    loading: 'তথ্য লোড হচ্ছে...',
    noData: 'কোনো তথ্য পাওয়া যায়নি',
    totalMembers: 'মোট সদস্য',
    activeMembers: 'সক্রিয় সদস্য',
    pendingApplications: 'অপেক্ষমাণ আবেদন',
    approvedIncome: 'মোট অনুমোদিত আয়',
    approvedExpenses: 'মোট অনুমোদিত ব্যয়',
    availableBalance: 'বর্তমান তহবিল স্থিতি',
    pendingTransactions: 'অপেক্ষমাণ লেনদেন',
    bankBalance: 'ব্যাংক স্থিতি',
    cashInHand: 'হাতে নগদ',
    myContributions: 'আমার অনুমোদিত জমা',
    myPending: 'আমার অপেক্ষমাণ জমা',
    monthlyChart: 'মাসিক আয় ও ব্যয় চিত্র',
    recentLedger: 'সাম্প্রতিক লেনদেন',
    announcements: 'সাংগঠনিক বিজ্ঞপ্তি',
    installApp: 'অ্যাপ ইনস্টল',
    offlineNotice: 'অফলাইন মোড — সংযোগ বিচ্ছিন্ন অবস্থায় আর্থিক লেনদেন বন্ধ থাকে।',
    statuses: {
      pending: 'অপেক্ষমাণ',
      approved: 'অনুমোদিত',
      rejected: 'প্রত্যাখ্যাত',
      cancelled: 'বাতিলকৃত',
      active: 'সক্রিয়',
      suspended: 'স্থগিত',
      resigned: 'পদত্যাগ',
      expelled: 'বহিষ্কৃত',
      planned: 'পরিকল্পিত',
      in_progress: 'চলমান',
      completed: 'সম্পন্ন',
      on_hold: 'স্থগিত',
      inactive: 'নিষ্ক্রিয়',
      closed: 'বন্ধ',
    },
    txTypes: {
      member_contribution: 'সদস্য অবদান',
      initial_deposit: 'প্রাথমিক জমা',
      monthly_contribution: 'মাসিক চাঁদা',
      donation: 'অনুদান',
      other_income: 'অন্যান্য আয়',
      expense: 'ব্যয়',
      bank_deposit: 'ব্যাংকে জমা (নগদ থেকে)',
      bank_withdrawal: 'ব্যাংক থেকে উত্তোলন',
      bank_transfer: 'আন্তঃব্যাংক স্থানান্তর',
      reversal: 'সংশোধনী রিভার্সাল',
    },
  },
  en: {
    appTagline: 'Social Cooperative & Savings Management',
    navDashboard: 'Dashboard',
    navMembers: 'Members',
    navFinance: 'Financial Ledger',
    navExpenses: 'Expenses',
    navProjects: 'Projects',
    navBanks: 'Bank Accounts',
    navReports: 'Reports',
    navAudit: 'Audit & Alerts',
    navSettings: 'Admin Settings',
    logout: 'Logout',
    save: 'Save Changes',
    cancel: 'Cancel',
    submit: 'Submit',
    approve: 'Approve',
    reject: 'Reject',
    reverse: 'Reverse Entry',
    search: 'Search...',
    loading: 'Loading records...',
    noData: 'No records found',
    totalMembers: 'Total Members',
    activeMembers: 'Active Members',
    pendingApplications: 'Pending Applications',
    approvedIncome: 'Total Approved Income',
    approvedExpenses: 'Total Approved Expenses',
    availableBalance: 'Current Available Balance',
    pendingTransactions: 'Pending Transactions',
    bankBalance: 'Total Bank Balance',
    cashInHand: 'Cash in Hand',
    myContributions: 'My Approved Contributions',
    myPending: 'My Pending Submissions',
    monthlyChart: 'Monthly Income vs Expense',
    recentLedger: 'Recent Transactions',
    announcements: 'Announcements',
    installApp: 'Install App',
    offlineNotice: 'Offline Mode — Financial submissions are disabled until reconnected.',
    statuses: {
      pending: 'Pending',
      approved: 'Approved',
      rejected: 'Rejected',
      cancelled: 'Cancelled',
      active: 'Active',
      suspended: 'Suspended',
      resigned: 'Resigned',
      expelled: 'Expelled',
      planned: 'Planned',
      in_progress: 'In Progress',
      completed: 'Completed',
      on_hold: 'On Hold',
      inactive: 'Inactive',
      closed: 'Closed',
    },
    txTypes: {
      member_contribution: 'Member Contribution',
      initial_deposit: 'Initial Deposit',
      monthly_contribution: 'Monthly Contribution',
      donation: 'Donation',
      other_income: 'Other Income',
      expense: 'Expense',
      bank_deposit: 'Cash to Bank Deposit',
      bank_withdrawal: 'Bank to Cash Withdrawal',
      bank_transfer: 'Inter-Bank Transfer',
      reversal: 'Audit Reversal',
    },
  },
} as const;

export function t(lang: Language) {
  return LABELS[lang];
}
