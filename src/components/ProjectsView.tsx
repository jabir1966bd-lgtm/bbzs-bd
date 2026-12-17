import React, { useEffect, useState } from 'react';
import { Edit3, FolderKanban, Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBDT, t } from '../i18n';
import type { AuthUser, Language, MemberItem, ProjectItem } from '../types';

interface ProjectsViewProps {
  user: AuthUser;
  lang: Language;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({ user, lang }) => {
  const labels = t(lang);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ProjectItem | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedBudget, setEstimatedBudget] = useState('');
  const [approvedBudget, setApprovedBudget] = useState('');
  const [startDate, setStartDate] = useState('');
  const [completionDate, setCompletionDate] = useState('');
  const [status, setStatus] = useState<ProjectItem['status']>('planned');
  const [responsibleMemberId, setResponsibleMemberId] = useState('');

  const canManage = user.isAdmin || user.permissions.includes('manage_projects');

  const loadData = async () => {
    setLoading(true);
    try {
      const [pRes, mRes] = await Promise.all([
        apiRequest<{ projects: ProjectItem[] }>('/api/projects'),
        apiRequest<{ members: MemberItem[] }>('/api/members'),
      ]);
      setProjects(pRes.projects);
      setMembers(mRes.members);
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

  const openAdd = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setEstimatedBudget('');
    setApprovedBudget('');
    setStartDate(new Date().toISOString().slice(0, 10));
    setCompletionDate('');
    setStatus('planned');
    setResponsibleMemberId(String(user.id));
    setShowModal(true);
  };

  const openEdit = (p: ProjectItem) => {
    setEditing(p);
    setName(p.name);
    setDescription(p.description || '');
    setEstimatedBudget(String(p.estimated_budget_poisha / 100));
    setApprovedBudget(String(p.approved_budget_poisha / 100));
    setStartDate(p.start_date || '');
    setCompletionDate(p.completion_date || '');
    setStatus(p.status);
    setResponsibleMemberId(p.responsible_member_id ? String(p.responsible_member_id) : '');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name,
        description,
        estimatedBudget: Number(estimatedBudget || 0),
        approvedBudget: Number(approvedBudget || 0),
        startDate,
        completionDate,
        status,
        responsibleMemberId: responsibleMemberId ? Number(responsibleMemberId) : null,
      };
      if (editing) {
        await apiRequest(`/api/projects/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice(lang === 'bn' ? 'প্রকল্প হালনাগাদ হয়েছে।' : 'Project updated.');
      } else {
        await apiRequest('/api/projects', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(lang === 'bn' ? 'নতুন উন্নয়ন প্রকল্প যুক্ত হয়েছে।' : 'Project created.');
      }
      setShowModal(false);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{labels.navProjects}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'প্রাতিষ্ঠানিক উন্নয়ন প্রকল্প, অনুমোদিত বাজেট এবং প্রকৃত ব্যয় পর্যবেক্ষণ করুন'
              : 'Track organizational development projects, approved budgets, and actual expenditures'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? 'নতুন প্রকল্প' : 'New Project'}</span>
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

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">{labels.loading}</div>
      ) : projects.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <FolderKanban className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{labels.noData}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => {
            const budget = p.approved_budget_poisha || p.estimated_budget_poisha || 1;
            const pct = Math.min(100, Math.round((p.actual_expense_poisha / budget) * 100));
            return (
              <div
                key={p.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {p.project_code} · {labels.statuses[p.status]}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{p.name}</h3>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {p.description && <p className="text-xs text-slate-600 dark:text-slate-400">{p.description}</p>}

                <div className="grid grid-cols-3 gap-2 text-xs border-t border-b border-slate-100 dark:border-slate-800 py-3">
                  <div>
                    <span className="text-slate-500 block">{lang === 'bn' ? 'প্রাক্কলিত' : 'Estimated'}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatBDT(p.estimated_budget_poisha, lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{lang === 'bn' ? 'অনুমোদিত বাজেট' : 'Approved'}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatBDT(p.approved_budget_poisha, lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{lang === 'bn' ? 'প্রকৃত ব্যয়' : 'Actual Spent'}</span>
                    <span className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                      {formatBDT(p.actual_expense_poisha, lang)}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-500">{lang === 'bn' ? 'বাজেট ব্যবহার' : 'Budget Utilization'}</span>
                    <span className="font-mono font-semibold tabular-nums">{pct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full rounded-full ${pct > 95 ? 'bg-rose-600' : 'bg-teal-600'}`}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {lang === 'bn' ? 'দায়িত্বপ্রাপ্ত:' : 'Lead:'} {p.responsible_name || '—'}
                  </span>
                  <span className="tabular-nums">
                    {p.start_date || '—'} → {p.completion_date || '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editing
                  ? lang === 'bn'
                    ? 'প্রকল্প সম্পাদনা'
                    : 'Edit Project'
                  : lang === 'bn'
                  ? 'নতুন উন্নয়ন প্রকল্প'
                  : 'New Development Project'}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'প্রকল্পের নাম *' : 'Project Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'বিবরণ' : 'Description'}
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'প্রাক্কলিত বাজেট (৳)' : 'Estimated Budget (BDT)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={estimatedBudget}
                    onChange={(e) => setEstimatedBudget(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'অনুমোদিত বাজেট (৳)' : 'Approved Budget (BDT)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={approvedBudget}
                    onChange={(e) => setApprovedBudget(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'শুরুর তারিখ' : 'Start Date'}
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'সমাপ্তির তারিখ' : 'Completion Date'}
                  </label>
                  <input
                    type="date"
                    value={completionDate}
                    onChange={(e) => setCompletionDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'অবস্থা' : 'Status'}
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProjectItem['status'])}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="planned">{labels.statuses.planned}</option>
                    <option value="in_progress">{labels.statuses.in_progress}</option>
                    <option value="completed">{labels.statuses.completed}</option>
                    <option value="on_hold">{labels.statuses.on_hold}</option>
                    <option value="cancelled">{labels.statuses.cancelled}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'দায়িত্বপ্রাপ্ত ব্যক্তি' : 'Responsible Person'}
                  </label>
                  <select
                    value={responsibleMemberId}
                    onChange={(e) => setResponsibleMemberId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">—</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {labels.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
