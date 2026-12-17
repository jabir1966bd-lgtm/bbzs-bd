import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Edit3,
  Eye,
  KeyRound,
  LayoutGrid,
  List,
  Plus,
  Printer,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { compressMemberPhoto } from '../lib/image';
import { formatBDT, t } from '../i18n';
import type {
  AuthUser,
  Language,
  MemberItem,
  OrganizationSettings,
  RoleItem,
  TransactionItem,
} from '../types';

interface MembersViewProps {
  user: AuthUser;
  settings: OrganizationSettings;
  lang: Language;
  onUserUpdated?: (user: AuthUser) => void;
}

export const MembersView: React.FC<MembersViewProps> = ({ user, settings, lang, onUserUpdated }) => {
  const labels = t(lang);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('0');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');

  // Modals / Drawers
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingMember, setEditingMember] = useState<MemberItem | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<{
    member: MemberItem;
    transactions: TransactionItem[];
  } | null>(null);
  const [photoPreviewMember, setPhotoPreviewMember] = useState<MemberItem | null>(null);
  const [resetTarget, setResetTarget] = useState<MemberItem | null>(null);
  const [newTempPassword, setNewTempPassword] = useState('');

  // Quick photo upload input
  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [quickPhotoTarget, setQuickPhotoTarget] = useState<MemberItem | null>(null);
  const [uploadingPhotoForId, setUploadingPhotoForId] = useState<number | null>(null);

  // Form fields
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [nomineeName, setNomineeName] = useState('');
  const [nomineeRelation, setNomineeRelation] = useState('');
  const [nomineeMobile, setNomineeMobile] = useState('');
  const [nomineeNid, setNomineeNid] = useState('');
  const [membershipDate, setMembershipDate] = useState(new Date().toISOString().slice(0, 10));
  const [roleId, setRoleId] = useState<number>(0);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'active' | 'pending'>('active');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const canAdd = user.isAdmin || user.permissions.includes('add_members');
  const canEdit = user.isAdmin || user.permissions.includes('edit_members');
  const canApprove = user.isAdmin || user.permissions.includes('approve_members');

  const canChangeMemberPhoto = (m: MemberItem) => canEdit || m.id === user.id;

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (roleFilter !== '0') qs.set('roleId', roleFilter);

      const [mRes, rRes] = await Promise.all([
        apiRequest<{ members: MemberItem[] }>(`/api/members?${qs.toString()}`),
        apiRequest<{ roles: RoleItem[] }>('/api/roles'),
      ]);
      setMembers(mRes.members);
      setRoles(rRes.roles);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter, roleFilter]);

  const openAddModal = () => {
    setEditingMember(null);
    setFullName('');
    setMobile('');
    setEmail('');
    setAddress('');
    setPhotoUrl('');
    setNomineeName('');
    setNomineeRelation('');
    setNomineeMobile('');
    setNomineeNid('');
    setMembershipDate(new Date().toISOString().slice(0, 10));
    setRoleId(roles.find((r) => r.slug === 'general_member')?.id || roles[0]?.id || 0);
    setUsername('');
    setPassword('');
    setStatus('active');
    setNotes('');
    setShowFormModal(true);
  };

  const openEditModal = (m: MemberItem) => {
    setEditingMember(m);
    setFullName(m.full_name);
    setMobile(m.mobile);
    setEmail(m.email || '');
    setAddress(m.address || '');
    setPhotoUrl(m.photo_url || '');
    setNomineeName(m.nominee_name || '');
    setNomineeRelation(m.nominee_relation || '');
    setNomineeMobile(m.nominee_mobile || '');
    setNomineeNid(m.nominee_nid || '');
    setMembershipDate(m.membership_date || new Date().toISOString().slice(0, 10));
    setRoleId(m.role_id || roles[0]?.id || 0);
    setNotes(m.notes || '');
    setShowFormModal(true);
  };

  const formatImageError = (err: unknown) => {
    const code = (err as Error).message;
    if (code === 'UNSUPPORTED_IMAGE_TYPE') {
      return lang === 'bn' ? 'শুধুমাত্র PNG, JPG বা WEBP ছবি অনুমোদিত।' : 'Only PNG, JPG, or WEBP images are allowed.';
    }
    if (code === 'IMAGE_TOO_LARGE') {
      return lang === 'bn' ? 'ছবির আকার ১৫ মেগাবাইটের কম হতে হবে।' : 'Image file must be under 15MB.';
    }
    return lang === 'bn' ? 'ছবি প্রক্রিয়াকরণ করা যায়নি।' : 'Failed to process photo.';
  };

  const handleFormPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const compressed = await compressMemberPhoto(file);
      setPhotoUrl(compressed);
    } catch (err) {
      setError(formatImageError(err));
    }
  };

  const saveMemberPhotoDirectly = async (member: MemberItem, nextPhotoUrl: string) => {
    setUploadingPhotoForId(member.id);
    setError('');
    try {
      if (member.id === user.id) {
        const res = await apiRequest<{ user: AuthUser }>('/api/auth/me/photo', {
          method: 'PUT',
          body: JSON.stringify({ photoUrl: nextPhotoUrl }),
        });
        onUserUpdated?.(res.user);
      } else {
        await apiRequest(`/api/members/${member.id}`, {
          method: 'PUT',
          body: JSON.stringify({ photoUrl: nextPhotoUrl }),
        });
      }

      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, photo_url: nextPhotoUrl } : m))
      );
      setSelectedProfile((prev) =>
        prev && prev.member.id === member.id
          ? { ...prev, member: { ...prev.member, photo_url: nextPhotoUrl } }
          : prev
      );
      setPhotoPreviewMember((prev) =>
        prev && prev.id === member.id ? { ...prev, photo_url: nextPhotoUrl } : prev
      );
      setNotice(
        nextPhotoUrl
          ? lang === 'bn'
            ? `${member.full_name}-এর ছবি সংরক্ষণ করা হয়েছে।`
            : `Photo updated for ${member.full_name}.`
          : lang === 'bn'
          ? `${member.full_name}-এর ছবি সরানো হয়েছে।`
          : `Photo removed for ${member.full_name}.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingPhotoForId(null);
    }
  };

  const triggerQuickPhotoUpload = (member: MemberItem) => {
    setQuickPhotoTarget(member);
    quickPhotoInputRef.current?.click();
  };

  const handleQuickPhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = quickPhotoTarget;
    setQuickPhotoTarget(null);
    if (!file || !target) return;

    try {
      const compressed = await compressMemberPhoto(file);
      await saveMemberPhotoDirectly(target, compressed);
    } catch (err) {
      setError(formatImageError(err));
    }
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingMember) {
        await apiRequest(`/api/members/${editingMember.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName,
            mobile,
            email,
            address,
            photoUrl,
            nomineeName,
            nomineeRelation,
            nomineeMobile,
            nomineeNid,
            membershipDate,
            roleId,
            notes,
          }),
        });
        if (editingMember.id === user.id && onUserUpdated) {
          const meRes = await apiRequest<{ user: AuthUser }>('/api/auth/me');
          onUserUpdated(meRes.user);
        }
        setNotice(lang === 'bn' ? 'সদস্যের তথ্য ও ছবি হালনাগাদ হয়েছে।' : 'Member profile updated.');
      } else {
        await apiRequest('/api/members', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            mobile,
            email,
            address,
            photoUrl,
            nomineeName,
            nomineeRelation,
            nomineeMobile,
            nomineeNid,
            membershipDate,
            roleId,
            username,
            password,
            status,
            notes,
          }),
        });
        setNotice(lang === 'bn' ? 'নতুন সদস্য সফলভাবে যোগ করা হয়েছে।' : 'New member created successfully.');
      }
      setShowFormModal(false);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (member: MemberItem, nextStatus: MemberItem['status']) => {
    setError('');
    try {
      await apiRequest(`/api/members/${member.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(
        lang === 'bn'
          ? `${member.full_name}-এর অবস্থা "${labels.statuses[nextStatus]}" করা হয়েছে।`
          : `${member.full_name} status updated to ${nextStatus}.`
      );
      await loadData();
      if (selectedProfile?.member.id === member.id) {
        openProfile(member.id);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openProfile = async (id: number) => {
    try {
      const res = await apiRequest<{ member: MemberItem; transactions: TransactionItem[] }>(`/api/members/${id}`);
      setSelectedProfile(res);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await apiRequest(`/api/members/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: newTempPassword }),
      });
      setNotice(
        lang === 'bn'
          ? `${resetTarget.full_name}-এর পাসওয়ার্ড রিসেট করা হয়েছে।`
          : `Password reset for ${resetTarget.full_name}.`
      );
      setResetTarget(null);
      setNewTempPassword('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const statusTextColor = (st: MemberItem['status']) =>
    st === 'active'
      ? 'text-emerald-700 dark:text-emerald-400'
      : st === 'pending'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-rose-700 dark:text-rose-400';

  return (
    <div className="space-y-5">
      {/* Hidden input used by quick-upload camera buttons */}
      <input
        ref={quickPhotoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleQuickPhotoFileChange}
        className="hidden"
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{labels.navMembers}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'সদস্যদের ছবি, প্রোফাইল, নমিনি তথ্য, পদবি ও সদস্যপদ অবস্থা পরিচালনা করুন'
              : 'Manage member portraits, profiles, nominee records, positions, and membership status'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              title={lang === 'bn' ? 'ছবিসহ কার্ড ভিউ' : 'Photo Card View'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'কার্ড ভিউ' : 'Cards'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title={lang === 'bn' ? 'তালিকা ভিউ' : 'Table View'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'তালিকা' : 'Table'}</span>
            </button>
          </div>

          {canAdd && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'নতুন সদস্য যোগ' : 'Add Member'}</span>
            </button>
          )}
        </div>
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

      {/* Search & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadData();
          }}
          className="flex-1 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'নাম, সদস্য আইডি বা মোবাইল নম্বর দিয়ে খুঁজুন...' : 'Search name, ID, or mobile...'}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            {lang === 'bn' ? 'খুঁজুন' : 'Search'}
          </button>
        </form>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value="0">{lang === 'bn' ? 'সকল পদবি' : 'All Positions'}</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {lang === 'bn' ? r.name_bn : r.name_en}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value="all">{lang === 'bn' ? 'সকল অবস্থা' : 'All Statuses'}</option>
          <option value="active">{labels.statuses.active}</option>
          <option value="pending">{labels.statuses.pending}</option>
          <option value="suspended">{labels.statuses.suspended}</option>
          <option value="resigned">{labels.statuses.resigned}</option>
          <option value="expelled">{labels.statuses.expelled}</option>
        </select>
      </div>

      {/* Members List / Photo Cards */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          {labels.loading}
        </div>
      ) : members.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          {labels.noData}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {members.map((m) => {
            const allowPhotoEdit = canChangeMemberPhoto(m);
            const isUploading = uploadingPhotoForId === m.id;
            return (
              <div
                key={m.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setPhotoPreviewMember(m)}
                      title={lang === 'bn' ? 'ছবি বড় করে দেখুন' : 'Preview photo'}
                      className="block rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600 cursor-pointer"
                    >
                      {m.photo_url ? (
                        <img
                          src={m.photo_url}
                          alt={m.full_name}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 object-cover"
                        />
                      ) : (
                        <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex flex-col items-center justify-center">
                          <span className="text-base font-bold">{m.full_name.slice(0, 2)}</span>
                        </div>
                      )}
                    </button>

                    {allowPhotoEdit && (
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => triggerQuickPhotoUpload(m)}
                        title={lang === 'bn' ? 'ছবি আপলোড / পরিবর্তন করুন' : 'Upload / Change Photo'}
                        className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-teal-700 hover:bg-teal-800 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{m.full_name}</h3>
                      <span className={`text-[11px] font-semibold whitespace-nowrap ${statusTextColor(m.status)}`}>
                        {labels.statuses[m.status]}
                      </span>
                    </div>
                    <p className="text-xs text-teal-700 dark:text-teal-400 font-medium truncate mt-0.5">
                      {lang === 'bn' ? m.role_name_bn : m.role_name_en}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                      {m.member_code} · @{m.username}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums mt-1">{m.mobile}</p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {lang === 'bn' ? 'মোট সঞ্চয় জমা' : 'Total Contributed'}
                    </p>
                    <p className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatBDT(m.total_contribution_poisha, lang)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openProfile(m.id)}
                      title={lang === 'bn' ? 'প্রোফাইল দেখুন' : 'View Profile'}
                      className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    {allowPhotoEdit && (
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => triggerQuickPhotoUpload(m)}
                        title={lang === 'bn' ? 'ছবি আপলোড' : 'Upload Photo'}
                        className="p-1.5 rounded-md text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-4 h-4" />
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(m)}
                        title={lang === 'bn' ? 'সম্পাদনা' : 'Edit'}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {canApprove && m.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(m, 'active')}
                        title={lang === 'bn' ? 'সদস্যপদ অনুমোদন' : 'Approve Membership'}
                        className="p-1.5 rounded-md text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4" />
                      </button>
                    )}
                    {canEdit && m.id !== user.id && m.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(m, 'suspended')}
                        title={lang === 'bn' ? 'স্থগিত করুন' : 'Suspend'}
                        className="p-1.5 rounded-md text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                      >
                        <UserX className="w-4 h-4" />
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(m);
                          setNewTempPassword('');
                        }}
                        title={lang === 'bn' ? 'পাসওয়ার্ড রিসেট' : 'Reset Password'}
                        className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <KeyRound className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-3 px-4">{lang === 'bn' ? 'ছবি ও সদস্য' : 'Photo & Member'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'পদবি' : 'Position'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'যোগাযোগ' : 'Contact'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'মোট জমা' : 'Contributed'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'কার্যক্রম' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setPhotoPreviewMember(m)}
                          className="shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer"
                        >
                          {m.photo_url ? (
                            <img
                              src={m.photo_url}
                              alt={m.full_name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 object-cover"
                            />
                          ) : (
                            <div className="w-10 h-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center text-xs font-bold">
                              {m.full_name.slice(0, 2)}
                            </div>
                          )}
                        </button>
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{m.full_name}</div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {m.member_code} · @{m.username}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                      {lang === 'bn' ? m.role_name_bn : m.role_name_en}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      <div>{m.mobile}</div>
                      {m.email && <div className="truncate max-w-[160px]">{m.email}</div>}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${statusTextColor(m.status)}`}>
                        {labels.statuses[m.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                      {formatBDT(m.total_contribution_poisha, lang)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openProfile(m.id)}
                          title={lang === 'bn' ? 'প্রোফাইল দেখুন' : 'View Profile'}
                          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canChangeMemberPhoto(m) && (
                          <button
                            type="button"
                            onClick={() => triggerQuickPhotoUpload(m)}
                            title={lang === 'bn' ? 'ছবি আপলোড' : 'Upload Photo'}
                            className="p-1.5 rounded-md text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                          >
                            <Camera className="w-4 h-4" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            title={lang === 'bn' ? 'সম্পাদনা' : 'Edit'}
                            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {canApprove && m.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(m, 'active')}
                            title={lang === 'bn' ? 'সদস্যপদ অনুমোদন' : 'Approve Membership'}
                            className="p-1.5 rounded-md text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                          >
                            <UserCheck className="w-4 h-4" />
                          </button>
                        )}
                        {canEdit && m.id !== user.id && m.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(m, 'suspended')}
                            title={lang === 'bn' ? 'স্থগিত করুন' : 'Suspend'}
                            className="p-1.5 rounded-md text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(m);
                              setNewTempPassword('');
                            }}
                            title={lang === 'bn' ? 'পাসওয়ার্ড রিসেট' : 'Reset Password'}
                            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Photo Lightbox Preview Modal */}
      {photoPreviewMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {photoPreviewMember.full_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {photoPreviewMember.member_code} ·{' '}
                  {lang === 'bn' ? photoPreviewMember.role_name_bn : photoPreviewMember.role_name_en}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoPreviewMember(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="aspect-square w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
              {photoPreviewMember.photo_url ? (
                <img
                  src={photoPreviewMember.photo_url}
                  alt={photoPreviewMember.full_name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-6">
                  <div className="w-20 h-20 mx-auto rounded-2xl bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center text-2xl font-bold mb-2">
                    {photoPreviewMember.full_name.slice(0, 2)}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'bn' ? 'এখনও কোনো ছবি আপলোড করা হয়নি' : 'No member photo uploaded yet'}
                  </p>
                </div>
              )}
            </div>

            {canChangeMemberPhoto(photoPreviewMember) && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerQuickPhotoUpload(photoPreviewMember)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'নতুন ছবি আপলোড' : 'Upload Photo'}</span>
                </button>
                {photoPreviewMember.photo_url && (
                  <button
                    type="button"
                    onClick={() => saveMemberPhotoDirectly(photoPreviewMember, '')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'সরান' : 'Remove'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Member Modal */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingMember
                  ? lang === 'bn'
                    ? 'সদস্যের তথ্য ও ছবি সম্পাদনা'
                    : 'Edit Member Profile & Photo'
                  : lang === 'bn'
                  ? 'নতুন সদস্য নিবন্ধন'
                  : 'Register New Member'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="space-y-4">
              {/* Prominent Member Photograph Section */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                <div className="shrink-0">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt="Member Preview"
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-xl object-cover border border-slate-300 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                      <Camera className="w-6 h-6" />
                    </div>
                  )}
                </div>

                <div className="flex-1 space-y-2 min-w-0">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {lang === 'bn' ? 'সদস্যের ছবি (Photograph)' : 'Member Photograph'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {lang === 'bn'
                        ? 'মোবাইল ক্যামেরা বা গ্যালারি থেকে যেকোনো PNG/JPG/WEBP ছবি আপলোড করুন (স্বয়ংক্রিয়ভাবে অপ্টিমাইজ হবে)।'
                        : 'Upload PNG, JPG, or WEBP from camera or gallery (auto-resized cleanly).'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ছবি বাছাই করুন' : 'Choose Photo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleFormPhotoUpload}
                        className="hidden"
                      />
                    </label>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => setPhotoUrl('')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ছবি সরান' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={photoUrl.startsWith('data:') ? '' : photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    placeholder={lang === 'bn' ? 'অথবা ছবির সরাসরি লিংক (https://...) দিন' : 'Or paste image URL (https://...)'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'পূর্ণ নাম *' : 'Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'মোবাইল নম্বর *' : 'Mobile Number *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'ইমেইল' : 'Email'}
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'সদস্যপদের তারিখ' : 'Membership Date'}
                  </label>
                  <input
                    type="date"
                    value={membershipDate}
                    onChange={(e) => setMembershipDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'সাংগঠনিক পদবি' : 'Assigned Position'}
                  </label>
                  <select
                    value={roleId}
                    onChange={(e) => setRoleId(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {lang === 'bn' ? r.name_bn : r.name_en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!editingMember && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'ইউজারনেম (ঐচ্ছিক)' : 'Username (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="auto-generated"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'প্রাথমিক পাসওয়ার্ড *' : 'Initial Password *'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'প্রাথমিক অবস্থা' : 'Initial Status'}
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as 'active' | 'pending')}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    >
                      {canApprove && <option value="active">{labels.statuses.active}</option>}
                      <option value="pending">{labels.statuses.pending}</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'bn' ? 'ঠিকানা' : 'Address'}
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  {lang === 'bn' ? 'নমিনির তথ্য' : 'Nominee Information'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    value={nomineeName}
                    onChange={(e) => setNomineeName(e.target.value)}
                    placeholder={lang === 'bn' ? 'নমিনির নাম' : 'Nominee Name'}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={nomineeRelation}
                    onChange={(e) => setNomineeRelation(e.target.value)}
                    placeholder={lang === 'bn' ? 'সম্পর্ক' : 'Relation'}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={nomineeMobile}
                    onChange={(e) => setNomineeMobile(e.target.value)}
                    placeholder={lang === 'bn' ? 'নমিনির মোবাইল' : 'Nominee Mobile'}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white tabular-nums"
                  />
                  <input
                    type="text"
                    value={nomineeNid}
                    onChange={(e) => setNomineeNid(e.target.value)}
                    placeholder={lang === 'bn' ? 'নমিনির NID' : 'Nominee NID'}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? '...' : labels.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Member Profile & Printable History Modal */}
      {selectedProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 my-8">
            <div className="no-print flex items-center justify-between mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'bn' ? 'সদস্য প্রোফাইল ও খতিয়ান' : 'Member Profile & History'}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'প্রিন্ট' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProfile(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    {selectedProfile.member.photo_url ? (
                      <img
                        src={selectedProfile.member.photo_url}
                        alt={selectedProfile.member.full_name}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-xl bg-teal-700 text-white flex items-center justify-center text-xl font-bold">
                        {selectedProfile.member.full_name.slice(0, 2)}
                      </div>
                    )}
                    {canChangeMemberPhoto(selectedProfile.member) && (
                      <button
                        type="button"
                        onClick={() => triggerQuickPhotoUpload(selectedProfile.member)}
                        title={lang === 'bn' ? 'ছবি পরিবর্তন করুন' : 'Change Photo'}
                        className="no-print absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-teal-700 hover:bg-teal-800 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center cursor-pointer"
                      >
                        <Camera className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                      {lang === 'bn' ? settings.org_name_bn : settings.org_name_en}
                    </p>
                    <h4 className="text-lg font-bold text-slate-900 dark:text-white">
                      {selectedProfile.member.full_name}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {selectedProfile.member.member_code} ·{' '}
                      {lang === 'bn' ? selectedProfile.member.role_name_bn : selectedProfile.member.role_name_en} ·{' '}
                      {labels.statuses[selectedProfile.member.status]}
                    </p>
                  </div>
                </div>

                {canEdit && selectedProfile.member.id !== user.id && (
                  <div className="no-print flex flex-wrap gap-2">
                    {(['active', 'suspended', 'resigned', 'expelled'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={selectedProfile.member.status === st}
                        onClick={() => handleStatusChange(selectedProfile.member, st)}
                        className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {labels.statuses[st]}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'মোবাইল:' : 'Mobile:'}</span>{' '}
                    <span className="font-medium tabular-nums">{selectedProfile.member.mobile}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'ইমেইল:' : 'Email:'}</span>{' '}
                    <span className="font-medium">{selectedProfile.member.email || '—'}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'ঠিকানা:' : 'Address:'}</span>{' '}
                    <span className="font-medium">{selectedProfile.member.address || '—'}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'যোগদানের তারিখ:' : 'Joined:'}</span>{' '}
                    <span className="font-medium tabular-nums">{selectedProfile.member.membership_date}</span>
                  </p>
                </div>
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-700 dark:text-slate-300">
                    {lang === 'bn' ? 'নমিনির তথ্য' : 'Nominee Information'}
                  </p>
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'নাম:' : 'Name:'}</span>{' '}
                    <span className="font-medium">{selectedProfile.member.nominee_name || '—'}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'সম্পর্ক:' : 'Relation:'}</span>{' '}
                    <span className="font-medium">{selectedProfile.member.nominee_relation || '—'}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">{lang === 'bn' ? 'মোবাইল / NID:' : 'Mobile / NID:'}</span>{' '}
                    <span className="font-medium tabular-nums">
                      {selectedProfile.member.nominee_mobile || '—'} / {selectedProfile.member.nominee_nid || '—'}
                    </span>
                  </p>
                </div>
              </div>

              <div>
                <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  {lang === 'bn' ? 'লেনদেনের ইতিহাস (অপরিবর্তনীয় রেকর্ড)' : 'Transaction History (Retained Records)'}
                </h5>
                {selectedProfile.transactions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">{labels.noData}</p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3">{lang === 'bn' ? 'কোড ও তারিখ' : 'Code & Date'}</th>
                          <th className="py-2 px-3">{lang === 'bn' ? 'বিবরণ' : 'Description'}</th>
                          <th className="py-2 px-3">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                          <th className="py-2 px-3 text-right">{lang === 'bn' ? 'পরিমাণ' : 'Amount'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {selectedProfile.transactions.map((tx) => (
                          <tr key={tx.id}>
                            <td className="py-2 px-3 font-mono tabular-nums">
                              {tx.transaction_code} · {tx.tx_date}
                            </td>
                            <td className="py-2 px-3">{tx.description}</td>
                            <td className="py-2 px-3">{labels.statuses[tx.status]}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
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
          </div>
        </div>
      )}

      {/* Password Reset Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
              {lang === 'bn' ? 'সদস্যের পাসওয়ার্ড রিসেট' : 'Reset Member Password'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              {resetTarget.full_name} ({resetTarget.member_code})
            </p>
            <form onSubmit={handleResetPassword} className="space-y-4">
              <input
                type="password"
                required
                minLength={8}
                value={newTempPassword}
                onChange={(e) => setNewTempPassword(e.target.value)}
                placeholder={lang === 'bn' ? 'নতুন অস্থায়ী পাসওয়ার্ড (৮+ অক্ষর)' : 'New temporary password (8+ chars)'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  {labels.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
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
