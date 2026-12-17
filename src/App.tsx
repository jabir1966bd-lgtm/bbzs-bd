import React, { useEffect, useState } from 'react';
import {
  Bell,
  FileBarChart2,
  FolderKanban,
  Globe,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Receipt,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api';
import { t } from './i18n';
import type { AuthUser, Language, OrganizationSettings, ThemeMode } from './types';
import { AuthView } from './components/AuthView';
import { AuditAndNotificationsView } from './components/AuditAndNotificationsView';
import { BanksView } from './components/BanksView';
import { DashboardView } from './components/DashboardView';
import { MembersView } from './components/MembersView';
import { OrgLogo } from './components/OrgLogo';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { ProjectsView } from './components/ProjectsView';
import { ReportsView } from './components/ReportsView';
import { SettingsAndRolesView } from './components/SettingsAndRolesView';
import { TransactionsView } from './components/TransactionsView';

interface BootstrapPayload {
  settings: OrganizationSettings;
  needsAdminClaim: boolean;
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [lang, setLang] = useState<Language>('bn');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadBootstrap = async () => {
    const res = await apiRequest<BootstrapPayload>('/api/public/bootstrap');
    setBootstrap(res);
    setLang(res.settings.default_language || 'bn');
    setTheme(res.settings.default_theme || 'light');
  };

  useEffect(() => {
    loadBootstrap().catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.lang = lang;
  }, [theme, lang]);

  useEffect(() => {
    if (!bootstrap?.settings) return;
    const title =
      lang === 'bn'
        ? `${bootstrap.settings.org_name_bn} — ${bootstrap.settings.org_name_en}`
        : `${bootstrap.settings.org_name_en} — ${bootstrap.settings.org_name_bn}`;
    document.title = title;
  }, [bootstrap?.settings, lang]);

  const refreshUnreadCount = async () => {
    if (!user) return;
    try {
      const res = await apiRequest<{ unreadCount: number }>('/api/notifications');
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    if (user) {
      refreshUnreadCount();
    }
  }, [user]);

  const handleAuthenticated = (token: string, authedUser: AuthUser) => {
    setAuthToken(token);
    setUser(authedUser);
    setLang(authedUser.preferredLanguage || bootstrap?.settings.default_language || 'bn');
    setTheme(authedUser.preferredTheme || bootstrap?.settings.default_theme || 'light');
    setActiveTab('dashboard');
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch {
      // Proceed clearing local memory state even if token already expired
    }
    setAuthToken(null);
    setUser(null);
    setUnreadCount(0);
    setActiveTab('dashboard');
  };

  const handleToggleLang = () => {
    const next: Language = lang === 'bn' ? 'en' : 'bn';
    setLang(next);
    if (user) {
      apiRequest('/api/auth/preferences', {
        method: 'PUT',
        body: JSON.stringify({ preferredLanguage: next }),
      }).catch(() => {});
    }
  };

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    if (user) {
      apiRequest('/api/auth/preferences', {
        method: 'PUT',
        body: JSON.stringify({ preferredTheme: next }),
      }).catch(() => {});
    }
  };

  if (!bootstrap) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-300">
        বন্ধুত্বের বন্ধন যুব সংঘ লোড হচ্ছে...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthView
          settings={bootstrap.settings}
          needsAdminClaim={bootstrap.needsAdminClaim}
          lang={lang}
          theme={theme}
          onToggleLang={handleToggleLang}
          onToggleTheme={handleToggleTheme}
          onAuthenticated={handleAuthenticated}
          onBootstrapRefresh={loadBootstrap}
        />
        <OfflineIndicator lang={lang} />
      </>
    );
  }

  const labels = t(lang);
  const can = (perm: string) => user.isAdmin || user.permissions.includes(perm);

  const navItems = [
    { id: 'dashboard', label: labels.navDashboard, icon: LayoutDashboard, visible: true },
    { id: 'members', label: labels.navMembers, icon: Users, visible: can('view_members') || true },
    { id: 'finance', label: labels.navFinance, icon: Wallet, visible: true },
    { id: 'expenses', label: labels.navExpenses, icon: Receipt, visible: can('view_financials') || can('record_expenses') },
    { id: 'projects', label: labels.navProjects, icon: FolderKanban, visible: true },
    { id: 'banks', label: labels.navBanks, icon: Landmark, visible: can('view_financials') || can('manage_banks') },
    { id: 'reports', label: labels.navReports, icon: FileBarChart2, visible: can('generate_reports') },
    { id: 'audit', label: labels.navAudit, icon: ShieldCheck, visible: true },
    { id: 'settings', label: labels.navSettings, icon: Settings, visible: true },
  ].filter((item) => item.visible);

  const mobileBottomNav = navItems.slice(0, 4);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <OrgLogo logoUrl={bootstrap.settings.logo_url} orgName={bootstrap.settings.org_name_bn} size="md" />
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {lang === 'bn' ? bootstrap.settings.org_name_bn : bootstrap.settings.org_name_en}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {lang === 'bn' ? user.roleNameBn : user.roleNameEn}
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="px-2 py-1 flex items-center gap-2.5 text-xs">
            {user.photoUrl ? (
              <img
                src={user.photoUrl}
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center text-xs font-bold shrink-0">
                {user.fullName.slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-white truncate">{user.fullName}</p>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums truncate">{user.memberCode}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{labels.logout}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="md:hidden p-2 -ml-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-bold text-slate-900 dark:text-white truncate whitespace-nowrap">
              {navItems.find((n) => n.id === activeTab)?.label || labels.navDashboard}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton lang={lang} />
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              aria-label="Notifications"
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleLang}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'EN' : 'বাং'}</span>
            </button>
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 pb-24 md:pb-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              user={user}
              settings={bootstrap.settings}
              lang={lang}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'members' && (
            <MembersView
              user={user}
              settings={bootstrap.settings}
              lang={lang}
              onUserUpdated={(nextUser) => setUser(nextUser)}
            />
          )}
          {activeTab === 'finance' && (
            <TransactionsView user={user} settings={bootstrap.settings} lang={lang} defaultSubTab="all" />
          )}
          {activeTab === 'expenses' && (
            <TransactionsView user={user} settings={bootstrap.settings} lang={lang} defaultSubTab="expense" />
          )}
          {activeTab === 'projects' && <ProjectsView user={user} lang={lang} />}
          {activeTab === 'banks' && <BanksView user={user} lang={lang} />}
          {activeTab === 'reports' && (
            <ReportsView settings={bootstrap.settings} lang={lang} />
          )}
          {activeTab === 'audit' && (
            <AuditAndNotificationsView
              user={user}
              lang={lang}
              onNotificationsChanged={refreshUnreadCount}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsAndRolesView
              user={user}
              settings={bootstrap.settings}
              lang={lang}
              onSettingsUpdated={(next) =>
                setBootstrap((prev) => (prev ? { ...prev, settings: next } : prev))
              }
              onSessionRotated={(token, nextUser) => {
                setAuthToken(token);
                setUser(nextUser);
              }}
              onForceLogout={handleLogout}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5">
        {mobileBottomNav.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400"
        >
          <Menu className="w-4 h-4" />
          <span>{lang === 'bn' ? 'আরও' : 'More'}</span>
        </button>
      </nav>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print md:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <OrgLogo logoUrl={bootstrap.settings.logo_url} orgName={bootstrap.settings.org_name_bn} size="sm" />
                <span className="text-sm font-bold truncate">
                  {lang === 'bn' ? bootstrap.settings.org_name_bn : bootstrap.settings.org_name_en}
                </span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold ${
                      activeTab === item.id
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400"
              >
                <LogOut className="w-4 h-4" />
                <span>{labels.logout}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator lang={lang} />
    </div>
  );
}
