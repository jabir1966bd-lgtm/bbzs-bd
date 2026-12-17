import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Landmark, Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBDT, t } from '../i18n';
import type { AuthUser, BankAccountItem, Language } from '../types';

interface BanksViewProps {
  user: AuthUser;
  lang: Language;
}

export const BanksView: React.FC<BanksViewProps> = ({ user, lang }) => {
  const labels = t(lang);
  const [banks, setBanks] = useState<BankAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Add Bank Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [bankName, setBankName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');

  // Transfer / Deposit / Withdrawal Modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferType, setTransferType] = useState<'bank_deposit' | 'bank_withdrawal' | 'bank_transfer'>('bank_deposit');
  const [sourceBankId, setSourceBankId] = useState('');
  const [targetBankId, setTargetBankId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDesc, setTransferDesc] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const canManage = user.isAdmin || user.permissions.includes('manage_banks');

  const loadBanks = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ banks: BankAccountItem[] }>('/api/banks');
      setBanks(res.banks);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBanks();
  }, []);

  const handleAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/banks', {
        method: 'POST',
        body: JSON.stringify({
          bankName,
          branchName,
          accountHolder,
          accountNumber,
          openingBalance: Number(openingBalance || 0),
        }),
      });
      setNotice(lang === 'bn' ? 'ব্যাংক হিসাব যুক্ত হয়েছে।' : 'Bank account added.');
      setShowAddModal(false);
      setBankName('');
      setBranchName('');
      setAccountHolder('');
      setAccountNumber('');
      setOpeningBalance('0');
      await loadBanks();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBankTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ transactionCode: string }>('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          txDate: new Date().toISOString().slice(0, 10),
          txType: transferType,
          amount: transferAmount,
          bankAccountId: Number(sourceBankId),
          targetBankAccountId: transferType === 'bank_transfer' ? Number(targetBankId) : null,
          description: transferDesc,
          idempotencyKey,
        }),
      });
      setNotice(
        lang === 'bn'
          ? `ব্যাংক লেনদেন ${res.transactionCode} অনুমোদনের জন্য জমা হয়েছে।`
          : `Bank movement ${res.transactionCode} submitted as Pending for approval.`
      );
      setShowTransferModal(false);
      await loadBanks();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openTransfer = () => {
    setIdempotencyKey(`bnk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    setSourceBankId(banks[0] ? String(banks[0].id) : '');
    setTargetBankId(banks[1] ? String(banks[1].id) : '');
    setTransferAmount('');
    setTransferDesc('');
    setShowTransferModal(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{labels.navBanks}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'আন্তঃব্যাংক স্থানান্তর কখনোই নতুন আয় বা ব্যয় হিসেবে গণনা হয় না'
              : 'Internal deposits, withdrawals, and transfers never inflate income or expenses'}
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-2 shrink-0">
            {banks.length > 0 && (
              <button
                type="button"
                onClick={openTransfer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
              >
                <ArrowLeftRight className="w-4 h-4" />
                <span>{lang === 'bn' ? 'জমা / উত্তোলন / ট্রান্সফার' : 'Deposit / Transfer'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'নতুন ব্যাংক অ্যাকাউন্ট' : 'Add Bank Account'}</span>
            </button>
          </div>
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

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">{labels.loading}</div>
      ) : banks.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <Landmark className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{labels.noData}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {banks.map((b) => (
            <div
              key={b.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-mono text-slate-500 tabular-nums">
                    {b.account_code} · {labels.statuses[b.status]}
                  </p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{b.bank_name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{b.branch_name}</p>
                </div>
                <Landmark className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              </div>

              <div className="text-xs space-y-1 border-t border-slate-100 dark:border-slate-800 pt-3">
                <p>
                  <span className="text-slate-500">{lang === 'bn' ? 'হিসাবধারী:' : 'Holder:'}</span>{' '}
                  <span className="font-medium text-slate-800 dark:text-slate-200">{b.account_holder}</span>
                </p>
                <p>
                  <span className="text-slate-500">{lang === 'bn' ? 'হিসাব নম্বর:' : 'Account No:'}</span>{' '}
                  <span className="font-mono font-medium tabular-nums text-slate-800 dark:text-slate-200">
                    {b.account_number}
                  </span>
                </p>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-baseline justify-between">
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    {lang === 'bn' ? 'বর্তমান স্থিতি' : 'Current Balance'}
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatBDT(b.current_balance_poisha, lang)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">
                    {lang === 'bn' ? 'প্রারম্ভিক' : 'Opening'}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {formatBDT(b.opening_balance_poisha, lang)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Bank Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'bn' ? 'নতুন ব্যাংক অ্যাকাউন্ট নিবন্ধন' : 'Register Bank Account'}
              </h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddBank} className="space-y-3">
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder={lang === 'bn' ? 'ব্যাংকের নাম *' : 'Bank Name *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder={lang === 'bn' ? 'শাখার নাম *' : 'Branch Name *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={accountHolder}
                onChange={(e) => setAccountHolder(e.target.value)}
                placeholder={lang === 'bn' ? 'হিসাবধারীর নাম *' : 'Account Holder *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder={lang === 'bn' ? 'হিসাব নম্বর *' : 'Account Number *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {lang === 'bn' ? 'প্রারম্ভিক স্থিতি (৳)' : 'Opening Balance (BDT)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {labels.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bank Deposit / Withdrawal / Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'bn' ? 'অভ্যন্তরীণ ব্যাংক লেনদেন' : 'Internal Bank Movement'}
              </h3>
              <button type="button" onClick={() => setShowTransferModal(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBankTx} className="space-y-3">
              <select
                value={transferType}
                onChange={(e) => setTransferType(e.target.value as typeof transferType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="bank_deposit">{labels.txTypes.bank_deposit}</option>
                <option value="bank_withdrawal">{labels.txTypes.bank_withdrawal}</option>
                <option value="bank_transfer">{labels.txTypes.bank_transfer}</option>
              </select>

              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {transferType === 'bank_transfer'
                    ? lang === 'bn'
                      ? 'উৎস ব্যাংক অ্যাকাউন্ট'
                      : 'Source Bank Account'
                    : lang === 'bn'
                    ? 'ব্যাংক অ্যাকাউন্ট'
                    : 'Bank Account'}
                </label>
                <select
                  value={sourceBankId}
                  onChange={(e) => setSourceBankId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} ({b.account_number_masked})
                    </option>
                  ))}
                </select>
              </div>

              {transferType === 'bank_transfer' && (
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    {lang === 'bn' ? 'গন্তব্য ব্যাংক অ্যাকাউন্ট' : 'Destination Bank Account'}
                  </label>
                  <select
                    value={targetBankId}
                    onChange={(e) => setTargetBankId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bank_name} ({b.account_number_masked})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                placeholder={lang === 'bn' ? 'টাকার পরিমাণ (৳) *' : 'Amount (BDT) *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />

              <input
                type="text"
                required
                value={transferDesc}
                onChange={(e) => setTransferDesc(e.target.value)}
                placeholder={lang === 'bn' ? 'লেনদেনের বিবরণ *' : 'Description *'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {labels.submit}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
