import React, { useEffect, useState } from 'react';
import { Bell, Check, Megaphone, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateTime, t } from '../i18n';
import type { AnnouncementItem, AuditLogItem, AuthUser, Language, NotificationItem } from '../types';

interface AuditAndNotificationsViewProps {
  user: AuthUser;
  lang: Language;
  onNotificationsChanged: () => void;
}

export const AuditAndNotificationsView: React.FC<AuditAndNotificationsViewProps> = ({
  user,
  lang,
  onNotificationsChanged,
}) => {
  const labels = t(lang);
  const canViewAudit = user.isAdmin || user.permissions.includes('view_audit_logs');
  const canAnnounce = user.isAdmin || user.permissions.includes('publish_announcements');

  const [tab, setTab] = useState<'notifications' | 'audit'>(canViewAudit ? 'notifications' : 'notifications');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<'normal' | 'important' | 'urgent'>('normal');
  const [posting, setPosting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const nRes = await apiRequest<{
        notifications: NotificationItem[];
        announcements: AnnouncementItem[];
      }>('/api/notifications');
      setNotifications(nRes.notifications);
      setAnnouncements(nRes.announcements);

      if (canViewAudit) {
        const aRes = await apiRequest<{ logs: AuditLogItem[] }>('/api/audit-logs');
        setAuditLogs(aRes.logs);
      }
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const markRead = async (id: number) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    await loadData();
    onNotificationsChanged();
  };

  const publishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setPosting(true);
    setError('');
    try {
      await apiRequest('/api/announcements', {
        method: 'POST',
        body: JSON.stringify({ title: annTitle, body: annBody, priority: annPriority }),
      });
      setAnnTitle('');
      setAnnBody('');
      await loadData();
      onNotificationsChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{labels.navAudit}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'সাংগঠনিক বিজ্ঞপ্তি, অনুমোদন সতর্কতা এবং অপরিবর্তনীয় অডিট লগ'
              : 'Organizational announcements, operational alerts, and immutable audit logs'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('notifications')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'notifications'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lang === 'bn' ? 'বিজ্ঞপ্তি ও নোটিফিকেশন' : 'Notifications & Notices'}
          </button>
          {canViewAudit && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'audit'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {lang === 'bn' ? 'অপরিবর্তনীয় অডিট লগ' : 'Immutable Audit Logs'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700">{error}</div>
      )}

      {tab === 'notifications' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
              <Bell className="w-4 h-4 text-teal-700" />
              <span>{lang === 'bn' ? 'ইন-অ্যাপ নোটিফিকেশন' : 'In-App Notifications'}</span>
            </h3>
            {loading ? (
              <p className="text-xs text-slate-500">{labels.loading}</p>
            ) : notifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">{labels.noData}</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {notifications.map((n) => (
                  <div key={n.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <p className={`text-sm ${n.is_read ? 'text-slate-700 dark:text-slate-300' : 'font-bold text-slate-900 dark:text-white'}`}>
                        {n.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                      <p className="text-[11px] text-slate-400 mt-1 tabular-nums">{formatDateTime(n.created_at, lang)}</p>
                    </div>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => markRead(n.id)}
                        title={lang === 'bn' ? 'পঠিত হিসেবে চিহ্নিত করুন' : 'Mark read'}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-5">
            {canAnnounce && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                  <Megaphone className="w-4 h-4 text-teal-700" />
                  <span>{lang === 'bn' ? 'নতুন বিজ্ঞপ্তি প্রকাশ করুন' : 'Publish Announcement'}</span>
                </h3>
                <form onSubmit={publishAnnouncement} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    placeholder={lang === 'bn' ? 'বিজ্ঞপ্তির শিরোনাম *' : 'Title *'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <textarea
                    rows={3}
                    required
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    placeholder={lang === 'bn' ? 'বিস্তারিত বার্তা *' : 'Announcement message *'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={annPriority}
                      onChange={(e) => setAnnPriority(e.target.value as typeof annPriority)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                    >
                      <option value="normal">{lang === 'bn' ? 'সাধারণ' : 'Normal'}</option>
                      <option value="important">{lang === 'bn' ? 'গুরুত্বপূর্ণ' : 'Important'}</option>
                      <option value="urgent">{lang === 'bn' ? 'জরুরি' : 'Urgent'}</option>
                    </select>
                    <button
                      type="submit"
                      disabled={posting}
                      className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {lang === 'bn' ? 'প্রকাশ করুন' : 'Publish'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">{labels.announcements}</h3>
              {announcements.length === 0 ? (
                <p className="text-xs text-slate-500">{labels.noData}</p>
              ) : (
                <div className="space-y-3">
                  {announcements.map((a) => (
                    <div key={a.id} className="border-b border-slate-100 dark:border-slate-800 pb-2.5 last:border-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">{a.title}</span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatDateTime(a.created_at, lang)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{a.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <ShieldAlert className="w-4 h-4 text-teal-700" />
            <span>
              {lang === 'bn'
                ? 'ডাটাবেজ ট্রিগার দ্বারা সুরক্ষিত — কোনো ব্যবহারকারী বা অ্যাডমিন অডিট লগ পরিবর্তন বা মুছে ফেলতে পারেন না।'
                : 'Protected by database immutability triggers — audit logs cannot be edited or deleted.'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'সময়' : 'Timestamp'}</th>
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'ব্যবহারকারী' : 'Actor'}</th>
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'কার্যক্রম' : 'Action'}</th>
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'রেকর্ড' : 'Entity / ID'}</th>
                  <th className="py-2.5 px-4">{lang === 'bn' ? 'পরিবর্তনের বিবরণ' : 'Change Snapshot'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-slate-500">
                      {log.created_at}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">{log.actor_name}</td>
                    <td className="py-2.5 px-4 font-mono text-teal-700 dark:text-teal-400">{log.action}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {log.entity_type} #{log.record_id}
                    </td>
                    <td className="py-2.5 px-4 max-w-md truncate font-mono text-[11px] text-slate-500">
                      {log.previous_value ? `Prev: ${log.previous_value} → ` : ''}
                      {log.new_value || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
