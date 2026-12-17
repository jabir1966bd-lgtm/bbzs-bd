import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock, Megaphone, Users, Wallet } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBDT, formatDateTime, formatLiveClock, t } from '../i18n';
import type {
  AnnouncementItem,
  AuthUser,
  FundSummary,
  Language,
  OrganizationSettings,
  TransactionItem,
} from '../types';
import { OrgLogo } from './OrgLogo';

interface DashboardData {
  memberStats: { total: number; active: number; pending: number; suspended: number } | null;
  financialSummary: FundSummary | null;
  myStats: { approved_contributions_poisha: number; pending_contributions_poisha: number };
  monthlySeries: Array<{ month: string; income_poisha: number; expense_poisha: number }>;
  recentTransactions: TransactionItem[];
  announcements: AnnouncementItem[];
}

interface DashboardViewProps {
  user: AuthUser;
  settings: OrganizationSettings;
  lang: Language;
  onNavigate: (tab: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  settings,
  lang,
  onNavigate,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());

  const labels = t(lang);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) {
          setData(res);
          setError('');
        }
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300">
        {error || labels.noData}
      </div>
    );
  }

  const maxChartVal = Math.max(
    100,
    ...data.monthlySeries.flatMap((m) => [m.income_poisha, m.expense_poisha])
  );

  return (
    <div className="space-y-6">
      {/* Organization Identity Header Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <OrgLogo logoUrl={settings.logo_url} orgName={settings.org_name_bn} size="lg" />
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? settings.org_name_bn : settings.org_name_en}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {settings.org_type} · {user.fullName} ({lang === 'bn' ? user.roleNameBn : user.roleNameEn})
            </p>
          </div>
        </div>
        <div className="text-left md:text-right">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'বর্তমান সময়' : 'Current Date & Time'}
          </p>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
            {formatLiveClock(now, lang)}
          </p>
        </div>
      </div>

      {/* KPI Grid (Role & Permission Aware) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {data.financialSummary ? (
          <>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{labels.availableBalance}</span>
                <Wallet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatBDT(data.financialSummary.totalAvailableFundPoisha, lang)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {labels.bankBalance}: {formatBDT(data.financialSummary.totalBankBalancePoisha, lang)} · {labels.cashInHand}:{' '}
                {formatBDT(data.financialSummary.cashInHandPoisha, lang)}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{labels.approvedIncome}</span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatBDT(data.financialSummary.totalApprovedIncomePoisha, lang)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn' ? 'শুধুমাত্র অনুমোদিত খতিয়ান' : 'Approved ledger entries only'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{labels.approvedExpenses}</span>
                <ArrowUpRight className="w-4 h-4 text-rose-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                {formatBDT(data.financialSummary.totalApprovedExpensePoisha, lang)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {labels.pendingTransactions}: {data.financialSummary.pendingCount}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{labels.myContributions}</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatBDT(data.myStats.approved_contributions_poisha, lang)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {user.memberCode}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{labels.myPending}</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                {formatBDT(data.myStats.pending_contributions_poisha, lang)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn' ? 'অনুমোদনের অপেক্ষায়' : 'Awaiting approval'}
              </p>
            </div>
          </>
        )}

        {data.memberStats && (
          <div
            onClick={() => onNavigate('members')}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 cursor-pointer hover:border-teal-600 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>{labels.totalMembers}</span>
              <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {data.memberStats.active} / {data.memberStats.total}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {labels.activeMembers}: {data.memberStats.active} · {labels.pendingApplications}:{' '}
              {data.memberStats.pending}
            </p>
          </div>
        )}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Income vs Expense Chart */}
        {data.financialSummary && (
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{labels.monthlyChart}</h3>
              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-teal-600 inline-block" />
                  {lang === 'bn' ? 'আয়' : 'Income'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                  {lang === 'bn' ? 'ব্যয়' : 'Expense'}
                </span>
              </div>
            </div>

            {data.monthlySeries.length === 0 ? (
              <div className="h-52 flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                <p>
                  {lang === 'bn'
                    ? 'অনুমোদিত লেনদেন যুক্ত হলে মাসিক আয়-ব্যয়ের চার্ট এখানে প্রদর্শিত হবে।'
                    : 'Monthly chart will appear once approved transactions are recorded.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('finance')}
                  className="mt-3 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
                >
                  {lang === 'bn' ? 'লেনদেন যুক্ত করুন' : 'Record Transaction'}
                </button>
              </div>
            ) : (
              <div className="h-56 flex items-end gap-4 pt-6 pb-2 border-b border-slate-200 dark:border-slate-800">
                {data.monthlySeries.map((m) => {
                  const incPct = Math.round((m.income_poisha / maxChartVal) * 100);
                  const expPct = Math.round((m.expense_poisha / maxChartVal) * 100);
                  return (
                    <div key={m.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                      <div className="w-full flex items-end justify-center gap-1.5 h-44">
                        <div
                          title={`${labels.approvedIncome}: ${formatBDT(m.income_poisha, lang)}`}
                          style={{ height: `${Math.max(4, incPct)}%` }}
                          className="w-5 md:w-7 bg-teal-600 rounded-t transition-all"
                        />
                        <div
                          title={`${labels.approvedExpenses}: ${formatBDT(m.expense_poisha, lang)}`}
                          style={{ height: `${Math.max(4, expPct)}%` }}
                          className="w-5 md:w-7 bg-rose-500 rounded-t transition-all"
                        />
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {m.month}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Announcements */}
        <div className={`${data.financialSummary ? 'lg:col-span-5' : 'lg:col-span-12'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5`}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>{labels.announcements}</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              {lang === 'bn' ? 'সব দেখুন' : 'View all'}
            </button>
          </div>

          {data.announcements.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              {lang === 'bn' ? 'কোনো নতুন বিজ্ঞপ্তি নেই।' : 'No active announcements.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.announcements.map((a) => (
                <div key={a.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</h4>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {formatDateTime(a.created_at, lang)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">{a.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{labels.recentLedger}</h3>
          <button
            type="button"
            onClick={() => onNavigate('finance')}
            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {lang === 'bn' ? 'পূর্ণ খতিয়ান দেখুন' : 'Open Ledger'}
          </button>
        </div>

        {data.recentTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {labels.noData}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'আইডি ও তারিখ' : 'Code & Date'}</th>
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'বিবরণ' : 'Description'}</th>
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-2.5 px-4 text-right">{lang === 'bn' ? 'পরিমাণ' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {data.recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-slate-900 dark:text-white tabular-nums">
                        {tx.transaction_code}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {tx.tx_date}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{tx.description}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {labels.txTypes[tx.tx_type as keyof typeof labels.txTypes] || tx.tx_type}
                        {tx.member_name ? ` · ${tx.member_name}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          tx.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : tx.status === 'pending'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {labels.statuses[tx.status as keyof typeof labels.statuses] || tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                      {formatBDT(tx.amount_poisha, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
