import React, { useEffect, useState } from 'react';
import {
  Check,
  FileText,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBDT, t } from '../i18n';
import type {
  AuthUser,
  BankAccountItem,
  CategoryItem,
  FundSummary,
  Language,
  MemberItem,
  OrganizationSettings,
  ProjectItem,
  TransactionItem,
} from '../types';

interface TransactionsViewProps {
  user: AuthUser;
  settings: OrganizationSettings;
  lang: Language;
  defaultSubTab?: 'all' | 'deposit' | 'expense' | 'pending';
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  user,
  settings,
  lang,
  defaultSubTab = 'all',
}) => {
  const labels = t(lang);
  const [subTab, setSubTab] = useState<'all' | 'deposit' | 'expense' | 'pending'>(defaultSubTab);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [summary, setSummary] = useState<FundSummary | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [banks, setBanks] = useState<BankAccountItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Submission modal
  const [formKind, setFormKind] = useState<'deposit' | 'expense' | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txType, setTxType] = useState('monthly_contribution');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [description, setDescription] = useState('');
  const [receiptName, setReceiptName] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Reject / Reverse modals
  const [rejectTarget, setRejectTarget] = useState<TransactionItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reverseTarget, setReverseTarget] = useState<TransactionItem | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<TransactionItem | null>(null);

  const canRecordDeposit = user.isAdmin || user.permissions.includes('record_deposits');
  const canRecordExpense = user.isAdmin || user.permissions.includes('record_expenses');
  const canApprove = user.isAdmin || user.permissions.includes('approve_transactions');
  const canReverse = user.isAdmin || user.permissions.includes('reverse_transactions');

  useEffect(() => {
    setSubTab(defaultSubTab);
  }, [defaultSubTab]);

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (subTab === 'pending') {
        qs.set('status', 'pending');
      } else if (statusFilter !== 'all') {
        qs.set('status', statusFilter);
      }
      if (subTab === 'expense') qs.set('entryKind', 'expense');
      if (subTab === 'deposit') qs.set('entryKind', 'income');
      if (search.trim()) qs.set('search', search.trim());

      const [txRes, catRes, memRes, prjRes] = await Promise.all([
        apiRequest<{ transactions: TransactionItem[]; summary: FundSummary | null }>(`/api/transactions?${qs.toString()}`),
        apiRequest<{ categories: CategoryItem[] }>('/api/categories'),
        apiRequest<{ members: MemberItem[] }>('/api/members'),
        apiRequest<{ projects: ProjectItem[] }>('/api/projects'),
      ]);

      let bankList: BankAccountItem[] = [];
      if (user.isAdmin || user.permissions.includes('view_financials') || user.permissions.includes('manage_banks')) {
        const bRes = await apiRequest<{ banks: BankAccountItem[] }>('/api/banks');
        bankList = bRes.banks;
      }

      setTransactions(txRes.transactions);
      setSummary(txRes.summary);
      setCategories(catRes.categories);
      setMembers(memRes.members);
      setProjects(prjRes.projects);
      setBanks(bankList);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [subTab, statusFilter]);

  const openForm = (kind: 'deposit' | 'expense') => {
    setFormKind(kind);
    setIdempotencyKey(`tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxType(kind === 'deposit' ? 'monthly_contribution' : 'expense');
    setAmount('');
    const filteredCats = categories.filter((c) => c.kind === (kind === 'deposit' ? 'income' : 'expense'));
    setCategoryId(filteredCats[0] ? String(filteredCats[0].id) : '');
    setMemberId(kind === 'deposit' ? String(user.id) : '');
    setBankAccountId('');
    setProjectId('');
    setDescription('');
    setReceiptName('');
    setReceiptDataUrl('');
    setError('');
  };

  const handleReceiptFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(file.type)) {
      setError(lang === 'bn' ? 'শুধুমাত্র PNG, JPG, WEBP বা PDF ফাইল অনুমোদিত।' : 'Only PNG, JPG, WEBP, or PDF files allowed.');
      return;
    }
    if (file.size > 1_800_000) {
      setError(lang === 'bn' ? 'ফাইল সাইজ ১.৮ MB এর কম হতে হবে।' : 'File must be under 1.8MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptName(file.name);
      setReceiptDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ transactionCode: string }>('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          txDate,
          txType: formKind === 'expense' ? 'expense' : txType,
          amount,
          categoryId: categoryId ? Number(categoryId) : null,
          memberId: memberId ? Number(memberId) : null,
          bankAccountId: bankAccountId ? Number(bankAccountId) : null,
          projectId: projectId ? Number(projectId) : null,
          description,
          receiptName,
          receiptDataUrl,
          idempotencyKey,
        }),
      });
      setNotice(
        lang === 'bn'
          ? `লেনদেন ${res.transactionCode} অনুমোদনের জন্য জমা হয়েছে।`
          : `Transaction ${res.transactionCode} submitted as Pending for approval.`
      );
      setFormKind(null);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (tx: TransactionItem) => {
    setError('');
    try {
      await apiRequest(`/api/transactions/${tx.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ remarks: 'Approved via ledger review' }),
      });
      setNotice(
        lang === 'bn'
          ? `লেনদেন ${tx.transaction_code} অনুমোদিত হয়েছে এবং তহবিলে যুক্ত হয়েছে।`
          : `Transaction ${tx.transaction_code} approved.`
      );
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setError('');
    try {
      await apiRequest(`/api/transactions/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason }),
      });
      setNotice(
        lang === 'bn'
          ? `লেনদেন ${rejectTarget.transaction_code} প্রত্যাখ্যান করা হয়েছে।`
          : `Transaction ${rejectTarget.transaction_code} rejected.`
      );
      setRejectTarget(null);
      setRejectReason('');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setError('');
    try {
      const res = await apiRequest<{ transactionCode: string }>(`/api/transactions/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason }),
      });
      setNotice(
        lang === 'bn'
          ? `সংশোধনী রিভার্সাল ${res.transactionCode} অনুমোদনের জন্য তৈরি হয়েছে।`
          : `Reversal entry ${res.transactionCode} submitted for approval.`
      );
      setReverseTarget(null);
      setReverseReason('');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {subTab === 'expense' ? labels.navExpenses : labels.navFinance}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'শুধুমাত্র অনুমোদিত লেনদেন তহবিলের চূড়ান্ত স্থিতিতে গণনা করা হয়'
              : 'Only approved transactions affect official fund balances'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canRecordDeposit && (
            <button
              type="button"
              onClick={() => openForm('deposit')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'জমা / আয় এন্ট্রি' : 'Record Deposit'}</span>
            </button>
          )}
          {canRecordExpense && (
            <button
              type="button"
              onClick={() => openForm('expense')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'ব্যয় আবেদন' : 'Record Expense'}</span>
            </button>
          )}
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{labels.approvedIncome}</p>
            <p className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {formatBDT(summary.totalApprovedIncomePoisha, lang)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{labels.approvedExpenses}</p>
            <p className="mt-1 text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums">
              {formatBDT(summary.totalApprovedExpensePoisha, lang)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{labels.availableBalance}</p>
            <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              {formatBDT(summary.totalAvailableFundPoisha, lang)}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{labels.pendingTransactions}</p>
            <p className="mt-1 text-lg font-bold text-amber-700 dark:text-amber-400 tabular-nums">
              {summary.pendingCount}
            </p>
          </div>
        </div>
      )}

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

      {/* Segmented Tabs + Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
          {([
            ['all', lang === 'bn' ? 'সকল খতিয়ান' : 'All Ledger'],
            ['deposit', lang === 'bn' ? 'আয় ও জমা' : 'Income'],
            ['expense', lang === 'bn' ? 'ব্যয়সমূহ' : 'Expenses'],
            ['pending', lang === 'bn' ? 'অনুমোদনের অপেক্ষায়' : 'Pending Approval'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                subTab === key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadData();
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={labels.search}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              {lang === 'bn' ? 'ফিল্টার' : 'Filter'}
            </button>
          </form>

          {subTab !== 'pending' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            >
              <option value="all">{lang === 'bn' ? 'সকল অবস্থা' : 'All Statuses'}</option>
              <option value="approved">{labels.statuses.approved}</option>
              <option value="pending">{labels.statuses.pending}</option>
              <option value="rejected">{labels.statuses.rejected}</option>
              <option value="cancelled">{labels.statuses.cancelled}</option>
            </select>
          )}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">{labels.loading}</div>
        ) : transactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{labels.noData}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-3 px-4">{lang === 'bn' ? 'লেনদেন নং ও তারিখ' : 'Code & Date'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'ধরন ও বিবরণ' : 'Type & Details'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'দাখিলকারী / অনুমোদনকারী' : 'Submitted / Approved'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'পরিমাণ' : 'Amount'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'কার্যক্রম' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {transactions.map((tx) => {
                  const selfBlocked =
                    tx.submitted_by === user.id && settings.allow_self_approval === 0;
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                          {tx.transaction_code}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">{tx.tx_date}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{tx.description}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {labels.txTypes[tx.tx_type as keyof typeof labels.txTypes] || tx.tx_type}
                          {tx.category_name_bn ? ` · ${lang === 'bn' ? tx.category_name_bn : tx.category_name_en}` : ''}
                          {tx.member_name ? ` · ${tx.member_name}` : ''}
                          {tx.project_name ? ` · ${tx.project_name}` : ''}
                        </div>
                        {tx.rejection_reason && (
                          <p className="text-xs text-rose-600 dark:text-rose-400 mt-0.5">
                            {lang === 'bn' ? 'কারণ:' : 'Reason:'} {tx.rejection_reason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                        <div>{tx.submitted_by_name || '—'}</div>
                        {tx.approved_by_name && (
                          <div className="text-[11px] text-slate-500">✓ {tx.approved_by_name}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            tx.status === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : tx.status === 'pending'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {labels.statuses[tx.status]}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          tx.entry_kind === 'income'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : tx.entry_kind === 'expense'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {tx.entry_kind === 'expense' ? '-' : ''}
                        {formatBDT(tx.amount_poisha, lang)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {tx.receipt_data_url && (
                            <button
                              type="button"
                              onClick={() => setReceiptPreview(tx)}
                              title={lang === 'bn' ? 'রসিদ দেখুন' : 'View Receipt'}
                              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <FileText className="w-4 h-4" />
                            </button>
                          )}
                          {tx.status === 'pending' && canApprove && (
                            <>
                              <button
                                type="button"
                                disabled={selfBlocked}
                                onClick={() => handleApprove(tx)}
                                title={
                                  selfBlocked
                                    ? lang === 'bn'
                                      ? 'নিজের দাখিল করা লেনদেন অনুমোদন করা যায় না'
                                      : 'Cannot approve your own transaction'
                                    : labels.approve
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{labels.approve}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectTarget(tx);
                                  setRejectReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>{labels.reject}</span>
                              </button>
                            </>
                          )}
                          {tx.status === 'approved' && tx.entry_kind !== 'reversal' && canReverse && (
                            <button
                              type="button"
                              onClick={() => {
                                setReverseTarget(tx);
                                setReverseReason('');
                              }}
                              title={labels.reverse}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{labels.reverse}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record Deposit / Expense Modal */}
      {formKind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {formKind === 'deposit'
                  ? lang === 'bn'
                    ? 'নতুন জমা / আয় এন্ট্রি (অনুমোদনের জন্য)'
                    : 'Submit Deposit / Income (Pending Approval)'
                  : lang === 'bn'
                  ? 'নতুন ব্যয় আবেদন (অনুমোদনের জন্য)'
                  : 'Submit Expense Request (Pending Approval)'}
              </h3>
              <button
                type="button"
                onClick={() => setFormKind(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitTransaction} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'তারিখ *' : 'Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'টাকার পরিমাণ (৳) *' : 'Amount (BDT) *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="1000.00"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              {formKind === 'deposit' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'আয়ের ধরন' : 'Income Type'}
                    </label>
                    <select
                      value={txType}
                      onChange={(e) => setTxType(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    >
                      <option value="monthly_contribution">{labels.txTypes.monthly_contribution}</option>
                      <option value="initial_deposit">{labels.txTypes.initial_deposit}</option>
                      <option value="member_contribution">{labels.txTypes.member_contribution}</option>
                      <option value="donation">{labels.txTypes.donation}</option>
                      <option value="other_income">{labels.txTypes.other_income}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'সংশ্লিষ্ট সদস্য (যদি প্রযোজ্য)' : 'Member (if applicable)'}
                    </label>
                    <select
                      value={memberId}
                      onChange={(e) => setMemberId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    >
                      <option value="">{lang === 'bn' ? 'সাধারণ / প্রযোজ্য নয়' : 'None / General'}</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} ({m.member_code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'হিসাবের খাত / ক্যাটাগরি' : 'Category'}
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {categories
                      .filter((c) => c.kind === (formKind === 'deposit' ? 'income' : 'expense'))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {lang === 'bn' ? c.name_bn : c.name_en}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'মাধ্যম (নগদ / ব্যাংক)' : 'Account (Cash / Bank)'}
                  </label>
                  <select
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'bn' ? 'হাতে নগদ (Cash)' : 'Cash in Hand'}</option>
                    {banks
                      .filter((b) => b.status === 'active')
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bank_name} ({b.account_number_masked})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {formKind === 'expense' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'উন্নয়ন প্রকল্পের সাথে যুক্ত করুন (ঐচ্ছিক)' : 'Link to Development Project (Optional)'}
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'bn' ? 'সাধারণ সাংগঠনিক ব্যয়' : 'General Organizational Expense'}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.project_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'বিস্তারিত বিবরণ *' : 'Description *'}
                </label>
                <textarea
                  rows={2}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'রসিদ / ভাউচার আপলোড (ছবি বা PDF)' : 'Supporting Receipt / Invoice (Image or PDF)'}
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleReceiptFile}
                  className="text-xs text-slate-600 dark:text-slate-400"
                />
                {receiptName && <p className="text-xs text-teal-700 mt-1">{receiptName}</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormKind(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {submitting ? '...' : labels.submit}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
              {lang === 'bn' ? 'লেনদেন প্রত্যাখ্যান করুন' : 'Reject Transaction'} ({rejectTarget.transaction_code})
            </h3>
            <form onSubmit={handleReject} className="space-y-3">
              <textarea
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={lang === 'bn' ? 'প্রত্যাখ্যানের সুস্পষ্ট কারণ লিখুন...' : 'Enter rejection reason...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {labels.reject}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
              {lang === 'bn' ? 'অডিটযোগ্য রিভার্সাল এন্ট্রি তৈরি' : 'Create Auditable Reversal Entry'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              {lang === 'bn'
                ? `অনুমোদিত লেনদেন ${reverseTarget.transaction_code} মুছে ফেলা যায় না। এটি বাতিলের জন্য একটি রিভার্সাল এন্ট্রি তৈরি হবে।`
                : `Approved entry ${reverseTarget.transaction_code} is immutable. This creates a compensating reversal entry pending approval.`}
            </p>
            <form onSubmit={handleReverse} className="space-y-3">
              <textarea
                rows={3}
                required
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder={lang === 'bn' ? 'সংশোধন বা রিভার্সালের কারণ...' : 'Reason for reversal...'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReverseTarget(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {labels.reverse}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Preview Modal */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {receiptPreview.transaction_code} · {receiptPreview.receipt_name || 'Receipt'}
              </h4>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {receiptPreview.receipt_data_url.startsWith('data:application/pdf') ? (
              <iframe
                title="Receipt PDF"
                src={receiptPreview.receipt_data_url}
                className="w-full h-96 rounded-lg border border-slate-200"
              />
            ) : (
              <img
                src={receiptPreview.receipt_data_url}
                alt="Supporting document"
                className="max-h-96 mx-auto rounded-lg object-contain"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
