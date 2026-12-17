import React, { useState } from 'react';
import { Camera, Eye, EyeOff, Globe, Lock, Moon, ShieldCheck, Sun, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { compressMemberPhoto } from '../lib/image';
import type { AuthUser, Language, OrganizationSettings, ThemeMode } from '../types';
import { OrgLogo } from './OrgLogo';
import { PWAInstallButton } from './PWAControls';

interface AuthViewProps {
  settings: OrganizationSettings;
  needsAdminClaim: boolean;
  lang: Language;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onBootstrapRefresh: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  settings,
  needsAdminClaim,
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onAuthenticated,
  onBootstrapRefresh,
}) => {
  const [mode, setMode] = useState<'login' | 'apply'>(needsAdminClaim ? 'login' : 'login');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // First-run admin claim state
  const [claimName, setClaimName] = useState('প্রতিষ্ঠাতা সভাপতি');
  const [claimMobile, setClaimMobile] = useState('01700000001');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');

  // Membership application state
  const [appName, setAppName] = useState('');
  const [appMobile, setAppMobile] = useState('');
  const [appEmail, setAppEmail] = useState('');
  const [appAddress, setAppAddress] = useState('');
  const [appPhotoUrl, setAppPhotoUrl] = useState('');
  const [appNomineeName, setAppNomineeName] = useState('');
  const [appNomineeRelation, setAppNomineeRelation] = useState('');
  const [appNomineeMobile, setAppNomineeMobile] = useState('');
  const [appPassword, setAppPassword] = useState('');

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (claimPassword.length < 8) {
      setError(lang === 'bn' ? 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।' : 'Password must be at least 8 characters.');
      return;
    }
    if (claimPassword !== claimConfirm) {
      setError(lang === 'bn' ? 'পাসওয়ার্ড দুটি মিলছে না।' : 'Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({
          fullName: claimName,
          mobile: claimMobile,
          email: claimEmail,
          password: claimPassword,
        }),
      });
      onBootstrapRefresh();
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleAppPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const compressed = await compressMemberPhoto(file);
      setAppPhotoUrl(compressed);
    } catch (err) {
      const code = (err as Error).message;
      if (code === 'UNSUPPORTED_IMAGE_TYPE') {
        setError(lang === 'bn' ? 'শুধুমাত্র PNG, JPG বা WEBP ছবি অনুমোদিত।' : 'Only PNG, JPG, or WEBP images are allowed.');
      } else if (code === 'IMAGE_TOO_LARGE') {
        setError(lang === 'bn' ? 'ছবির আকার ১৫ মেগাবাইটের কম হতে হবে।' : 'Image file must be under 15MB.');
      } else {
        setError(lang === 'bn' ? 'ছবি প্রক্রিয়াকরণ করা যায়নি।' : 'Could not process selected photo.');
      }
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await apiRequest<{ memberCode: string; username: string }>('/api/auth/apply', {
        method: 'POST',
        body: JSON.stringify({
          fullName: appName,
          mobile: appMobile,
          email: appEmail,
          address: appAddress,
          photoUrl: appPhotoUrl,
          nomineeName: appNomineeName,
          nomineeRelation: appNomineeRelation,
          nomineeMobile: appNomineeMobile,
          password: appPassword,
        }),
      });
      setSuccessMsg(
        lang === 'bn'
          ? `আবেদন সফলভাবে জমা হয়েছে! আপনার আবেদন নম্বর: ${res.memberCode} (ইউজারনেম: ${res.username})। অ্যাডমিন অনুমোদনের পর আপনি লগইন করতে পারবেন।`
          : `Application submitted! Reference: ${res.memberCode} (Username: ${res.username}). You can log in once an administrator approves your membership.`
      );
      setAppName('');
      setAppMobile('');
      setAppEmail('');
      setAppAddress('');
      setAppPhotoUrl('');
      setAppNomineeName('');
      setAppNomineeRelation('');
      setAppNomineeMobile('');
      setAppPassword('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between p-4 md:p-8">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <OrgLogo logoUrl={settings.logo_url} orgName={settings.org_name_bn} size="md" />
          <span className="text-base font-bold text-slate-900 dark:text-white truncate">
            {lang === 'bn' ? settings.org_name_bn : settings.org_name_en}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton lang={lang} />
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'English' : 'বাংলা'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <section className="lg:col-span-5 flex flex-col justify-center space-y-5 p-2">
          <div className="space-y-2">
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
              {settings.org_name_en} · {lang === 'bn' ? `প্রতিষ্ঠিত ${settings.establishment_year}` : `Est. ${settings.establishment_year}`}
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              {lang === 'bn' ? settings.org_name_bn : settings.org_name_en}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {lang === 'bn'
                ? 'সদস্যদের সঞ্চয়, অনুমোদনভিত্তিক আর্থিক খতিয়ান, উন্নয়ন প্রকল্প এবং ব্যাংক হিসাব পরিচালনার নিরাপদ ডিজিটাল প্ল্যাটফর্ম।'
                : 'A secure cooperative ledger for member savings, multi-step transaction approvals, development projects, and bank reconciliation.'}
            </p>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3 text-sm text-slate-600 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'অনুমোদন ছাড়া কোনো জমা বা ব্যয় মূল তহবিলে যুক্ত হয় না'
                  : 'Only approved ledger entries affect official fund balances'}
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'পদবি ও অনুমতি ভিত্তিক সার্ভার-স্তরের সুরক্ষা এবং অপরিবর্তনীয় অডিট লগ'
                  : 'Server-enforced role permissions and immutable audit trail'}
              </span>
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 md:p-8">
          {needsAdminClaim ? (
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {lang === 'bn' ? 'প্রথমবার অ্যাডমিন অ্যাকাউন্ট সেটআপ' : 'First-Run Administrator Setup'}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {lang === 'bn'
                  ? 'সংগঠনের সভাপতি (অ্যাডমিন) অ্যাকাউন্টের পাসওয়ার্ড সেট করে সিস্টেম চালু করুন। একবার সেটআপ সম্পন্ন হলে এই ফর্মটি স্থায়ীভাবে বন্ধ হয়ে যাবে।'
                  : 'Set the initial President (Admin) password to initialize the cooperative system. This one-time setup locks permanently once claimed.'}
              </p>

              {error && (
                <div className="mt-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <form onSubmit={handleClaimAdmin} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'সভাপতির পূর্ণ নাম' : 'President Full Name'}
                    </label>
                    <input
                      type="text"
                      required
                      value={claimName}
                      onChange={(e) => setClaimName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile Number'}
                    </label>
                    <input
                      type="text"
                      required
                      value={claimMobile}
                      onChange={(e) => setClaimMobile(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {lang === 'bn' ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
                  </label>
                  <input
                    type="email"
                    value={claimEmail}
                    onChange={(e) => setClaimEmail(e.target.value)}
                    placeholder="president@bondhutter-bondhon.org"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'অ্যাডমিন পাসওয়ার্ড (ন্যূনতম ৮ অক্ষর)' : 'Admin Password (min 8 chars)'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={claimPassword}
                      onChange={(e) => setClaimPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm Password'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={claimConfirm}
                      onChange={(e) => setClaimConfirm(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'লগইন ইউজারনেম হবে: president অথবা সদস্য আইডি BBZS-2023-001'
                    : 'Login identifier will be: president or Member ID BBZS-2023-001'}
                </p>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {loading
                    ? lang === 'bn'
                      ? 'প্রক্রিয়া চলছে...'
                      : 'Initializing...'
                    : lang === 'bn'
                    ? 'অ্যাডমিন অ্যাকাউন্ট চালু করুন'
                    : 'Initialize Admin Account'}
                </button>
              </form>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setSuccessMsg('');
                  }}
                  className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lang === 'bn' ? 'সদস্য লগইন' : 'Member Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('apply');
                    setError('');
                    setSuccessMsg('');
                  }}
                  className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'apply'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lang === 'bn' ? 'সদস্যপদের আবেদন' : 'Apply for Membership'}
                </button>
              </div>

              {error && (
                <div className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {successMsg && (
                <div className="mb-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  {successMsg}
                </div>
              )}

              {mode === 'login' ? (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'ইউজারনেম, সদস্য আইডি অথবা মোবাইল নম্বর' : 'Username, Member ID, or Mobile'}
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: president বা BBZS-2023-001' : 'e.g. president or BBZS-2023-001'}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'পাসওয়ার্ড' : 'Password'}
                    </label>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 pr-10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        aria-label="Toggle password visibility"
                        className="absolute right-2.5 top-2.5 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    {loading
                      ? lang === 'bn'
                        ? 'যাচাই করা হচ্ছে...'
                        : 'Signing in...'
                      : lang === 'bn'
                      ? 'প্রবেশ করুন'
                      : 'Sign In'}
                  </button>

                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center pt-1">
                    {lang === 'bn'
                      ? 'পাসওয়ার্ড ভুলে গেলে সংগঠনের সভাপতি বা অনুমোদিত অ্যাডমিনের সাথে যোগাযোগ করুন।'
                      : 'Forgot your password? Contact your cooperative administrator for a password reset.'}
                  </p>
                </form>
              ) : (
                <form onSubmit={handleApply} className="space-y-3.5">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pb-1">
                    <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'আবেদন জমা দেওয়ার পর কার্যকরী কমিটির অনুমোদন সাপেক্ষে সদস্যপদ সক্রিয় হবে।'
                        : 'Applications remain Pending until reviewed and approved by an authorized administrator.'}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    {appPhotoUrl ? (
                      <div className="relative shrink-0">
                        <img
                          src={appPhotoUrl}
                          alt="Applicant"
                          className="w-14 h-14 rounded-xl object-cover border border-slate-300 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => setAppPhotoUrl('')}
                          aria-label="Remove photo"
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                        <Camera className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {lang === 'bn' ? 'সদস্যের ছবি' : 'Member Photograph'}
                      </label>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                        {lang === 'bn' ? 'পাসপোর্ট বা স্পষ্ট মুখমণ্ডলের ছবি আপলোড করুন' : 'Upload a clear portrait photo (PNG, JPG, WEBP)'}
                      </p>
                      <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ছবি বাছাই করুন' : 'Choose Photo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleAppPhotoChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'bn' ? 'পূর্ণ নাম *' : 'Full Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={appName}
                        onChange={(e) => setAppName(e.target.value)}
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
                        value={appMobile}
                        onChange={(e) => setAppMobile(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'bn' ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
                      </label>
                      <input
                        type="email"
                        value={appEmail}
                        onChange={(e) => setAppEmail(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'bn' ? 'পাসওয়ার্ড (ন্যূনতম ৮ অক্ষর) *' : 'Password (min 8 chars) *'}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={appPassword}
                        onChange={(e) => setAppPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {lang === 'bn' ? 'ঠিকানা' : 'Address'}
                    </label>
                    <input
                      type="text"
                      value={appAddress}
                      onChange={(e) => setAppAddress(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'bn' ? 'নমিনির নাম' : 'Nominee Name'}
                      </label>
                      <input
                        type="text"
                        value={appNomineeName}
                        onChange={(e) => setAppNomineeName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'bn' ? 'সম্পর্ক' : 'Relation'}
                      </label>
                      <input
                        type="text"
                        value={appNomineeRelation}
                        onChange={(e) => setAppNomineeRelation(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'bn' ? 'নমিনির মোবাইল' : 'Nominee Mobile'}
                      </label>
                      <input
                        type="text"
                        value={appNomineeMobile}
                        onChange={(e) => setAppNomineeMobile(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    {loading
                      ? lang === 'bn'
                        ? 'জমা হচ্ছে...'
                        : 'Submitting...'
                      : lang === 'bn'
                      ? 'সদস্যপদের আবেদন জমা দিন'
                      : 'Submit Membership Application'}
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-400">
        {lang === 'bn' ? settings.org_name_bn : settings.org_name_en} · {settings.address || 'Bangladesh'}
      </footer>
    </div>
  );
};
