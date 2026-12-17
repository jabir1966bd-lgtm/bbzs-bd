import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBDT, t } from '../i18n';
import type { BankAccountItem, FundSummary, Language, OrganizationSettings } from '../types';
import { OrgLogo } from './OrgLogo';

interface ReportsViewProps {
  settings: OrganizationSettings;
  lang: Language;
}

type ReportType =
  | 'fund_balance'
  | 'daily'
  | 'monthly'
  | 'yearly'
  | 'member_contributions'
  | 'income'
  | 'expenses'
  | 'approvals'
  | 'projects';

interface ReportResponse {
  type: ReportType;
  date: string;
  month: string;
  year: string;
  summary: FundSummary;
  banks: BankAccountItem[];
  rows: Array<Record<string, unknown>>;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ settings, lang }) => {
  const labels = t(lang);
  const [reportType, setReportType] = useState<ReportType>('fund_balance');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reportOptions: Array<{ id: ReportType; bn: string; en: string }> = [
    { id: 'fund_balance', bn: 'বর্তমান তহবিল স্থিতি প্রতিবেদন', en: 'Current Fund Balance Report' },
    { id: 'daily', bn: 'দৈনিক আর্থিক প্রতিবেদন', en: 'Daily Financial Report' },
    { id: 'monthly', bn: 'মাসিক আর্থিক প্রতিবেদন', en: 'Monthly Financial Report' },
    { id: 'yearly', bn: 'বার্ষিক আর্থিক প্রতিবেদন', en: 'Yearly Financial Report' },
    { id: 'member_contributions', bn: 'সদস্যভিত্তিক অবদান প্রতিবেদন', en: 'Member Contribution Report' },
    { id: 'income', bn: 'আয়ের খতিয়ান প্রতিবেদন', en: 'Income Report' },
    { id: 'expenses', bn: 'ব্যয়ের খতিয়ান প্রতিবেদন', en: 'Expense Report' },
    { id: 'approvals', bn: 'লেনদেন অনুমোদন প্রতিবেদন', en: 'Transaction Approval Report' },
    { id: 'projects', bn: 'প্রকল্প উন্নয়ন প্রতিবেদন', en: 'Project Development Report' },
  ];

  const loadReport = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: reportType, date, month, year });
      const res = await apiRequest<ReportResponse>(`/api/reports?${qs.toString()}`);
      setData(res);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, date, month, year]);

  const formatCellValue = (key: string, val: unknown): string => {
    if (val === null || val === undefined) return '';
    if (key.endsWith('_poisha')) {
      return (Number(val) / 100).toFixed(2);
    }
    return String(val);
  };

  const downloadCSV = () => {
    if (!data || data.rows.length === 0) return;
    const headers = Object.keys(data.rows[0]);
    const escapeCsv = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...data.rows.map((r) => headers.map((h) => escapeCsv(formatCellValue(h, r[h]))).join(',')),
    ];
    // UTF-8 BOM ensures Excel opens Bangla Unicode cleanly
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bondhutter-${reportType}-${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadExcel = () => {
    if (!data || data.rows.length === 0) return;
    const headers = Object.keys(data.rows[0]);
    const tableRows = data.rows
      .map(
        (r) =>
          `<tr>${headers
            .map((h) => `<td>${formatCellValue(h, r[h]).replace(/</g, '&lt;')}</td>`)
            .join('')}</tr>`
      )
      .join('');

    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
        <head><meta charset="UTF-8" /></head>
        <body>
          <h3>${settings.org_name_bn} (${settings.org_name_en})</h3>
          <p>Report: ${reportType} | Date: ${date}</p>
          <table border="1">
            <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </body>
      </html>
    `;
    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bondhutter-${reportType}-${date}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeTitle = reportOptions.find((o) => o.id === reportType);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{labels.navReports}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'ডাটাবেজের প্রকৃত অনুমোদিত তথ্যের ভিত্তিতে প্রিন্টযোগ্য A4, PDF, Excel ও CSV প্রতিবেদন'
              : 'Database-backed printable A4, PDF, Excel, and CSV financial reports'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={downloadCSV}
            disabled={!data || data.rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={downloadExcel}
            disabled={!data || data.rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'A4 প্রিন্ট / PDF' : 'Print A4 / Save PDF'}</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
            {lang === 'bn' ? 'প্রতিবেদনের ধরন' : 'Report Type'}
          </label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          >
            {reportOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {lang === 'bn' ? opt.bn : opt.en}
              </option>
            ))}
          </select>
        </div>

        {reportType === 'daily' && (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'bn' ? 'তারিখ' : 'Date'}
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs tabular-nums"
            />
          </div>
        )}
        {reportType === 'monthly' && (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'bn' ? 'মাস' : 'Month'}
            </label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs tabular-nums"
            />
          </div>
        )}
        {reportType === 'yearly' && (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'bn' ? 'বছর' : 'Year'}
            </label>
            <input
              type="number"
              min="2020"
              max="2099"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs tabular-nums"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700">{error}</div>
      )}

      {/* Printable A4 Sheet */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 md:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <OrgLogo logoUrl={settings.logo_url} orgName={settings.org_name_bn} size="md" />
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{settings.org_name_bn}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {settings.org_name_en} · {settings.address}
              </p>
            </div>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? activeTitle?.bn : activeTitle?.en}
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {lang === 'bn' ? 'প্রস্তুতের তারিখ:' : 'Generated:'} {new Date().toISOString().slice(0, 10)}
            </p>
          </div>
        </div>

        {loading || !data ? (
          <div className="py-10 text-center text-sm text-slate-500">{labels.loading}</div>
        ) : (
          <>
            {/* Executive Financial Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div>
                <span className="text-[11px] text-slate-500 block">{labels.approvedIncome}</span>
                <span className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatBDT(data.summary.totalApprovedIncomePoisha, lang)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">{labels.approvedExpenses}</span>
                <span className="text-sm font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                  {formatBDT(data.summary.totalApprovedExpensePoisha, lang)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">{labels.bankBalance}</span>
                <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatBDT(data.summary.totalBankBalancePoisha, lang)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">{labels.availableBalance}</span>
                <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatBDT(data.summary.totalAvailableFundPoisha, lang)}
                </span>
              </div>
            </div>

            {data.rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">{labels.noData}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50">
                      {Object.keys(data.rows[0]).map((col) => (
                        <th key={col} className="py-2.5 px-3 font-semibold text-slate-600 dark:text-slate-300 capitalize">
                          {col.replace(/_poisha$/, '').replace(/_/g, ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.rows.map((row, idx) => (
                      <tr key={idx}>
                        {Object.entries(row).map(([key, val]) => (
                          <td key={key} className="py-2 px-3 tabular-nums text-slate-800 dark:text-slate-200">
                            {key.endsWith('_poisha') ? formatBDT(Number(val || 0), lang) : String(val ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="pt-8 grid grid-cols-3 gap-8 text-center text-xs text-slate-600 dark:text-slate-400">
              <div className="border-t border-slate-300 dark:border-slate-700 pt-2">
                {lang === 'bn' ? 'কোষাধ্যক্ষ' : 'Treasurer'}
              </div>
              <div className="border-t border-slate-300 dark:border-slate-700 pt-2">
                {lang === 'bn' ? 'সাধারণ সম্পাদক' : 'General Secretary'}
              </div>
              <div className="border-t border-slate-300 dark:border-slate-700 pt-2">
                {lang === 'bn' ? 'সভাপতি' : 'President'}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
