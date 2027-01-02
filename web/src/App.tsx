import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  ArrowsClockwise,
  BookOpen,
  CalendarBlank,
  ChartBar,
  ClockCounterClockwise,
  Gear,
  MagnifyingGlass,
  Moon,
  Pause,
  Play,
  Sun,
} from '@phosphor-icons/react';
import { api, getAuthToken, onAuthExpired, setAuthToken } from './lib/api';
import { clearCacheSeeds, queryClient, queryKeys } from './lib/queryClient';
import { useTheme } from './lib/theme';
import { ToastProvider, useToast } from './lib/toast';
import { useEventStream } from './lib/useEventStream';
import { useIsCoarsePointer, useIsDesktop } from './lib/useMediaQuery';
import {
  useBooksQuery,
  useDashboardQuery,
  useGuardMutations,
  useSmartPlanQuery,
  useStatsQuery,
  useTaskMutations,
  useTasksQuery,
} from './lib/useAppQueries';
import { LoginPage } from './pages/LoginPage';
import { LiveReadingDock } from './components/LiveReadingDock';
import { PauseDurationSheet } from './components/PauseDurationMenu';
import { BookConfigSheet, type BookConfigTarget } from './components/BookConfigSheet';
import { BookDetailDrawer } from './components/BookDetailDrawer';
import { QrLoginModal } from './components/QrLoginModal';
import { fmtDurationHours } from './lib/format';
import { DashboardSkeleton } from './components/Skeletons';
import type { NavTab } from './components/CommandPalette';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ShelfPage = lazy(() => import('./pages/ShelfPage'));
const SchedulePage = lazy(() => import('./pages/SchedulePage'));
const LogsPage = lazy(() => import('./pages/LogsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const CommandPalette = lazy(() => import('./components/CommandPalette'));

function getInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'dashboard';
  const sp = new URLSearchParams(window.location.search);
  const raw = sp.get('tab');
  if (raw === 'shelf' || raw === 'schedule' || raw === 'logs' || raw === 'settings' || raw === 'dashboard') {
    return raw;
  }
  if (raw === 'smart' || raw === 'tasks') return 'schedule';
  return 'dashboard';
}

function WorkspaceShell({ token, onLoggedOut }: { token: string; onLoggedOut: () => void }) {
  const toast = useToast();
  const { theme, setTheme, toggle: toggleTheme } = useTheme();
  const isDesktop = useIsDesktop();
  const isCoarse = useIsCoarsePointer();
  const enableDesktopPalette = isDesktop && !isCoarse;

  const [tab, setTab] = useState<NavTab>(getInitialTab);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [qrState, setQrState] = useState<{ open: boolean; reauth: boolean }>({ open: false, reauth: false });
  const [configTarget, setConfigTarget] = useState<BookConfigTarget | null>(null);
  const [detailBookId, setDetailBookId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [syncingTop, setSyncingTop] = useState(false);

  const sseLive = useEventStream(token);

  const dashQ = useDashboardQuery(Boolean(token));
  const statsQ = useStatsQuery(Boolean(token));
  const booksQ = useBooksQuery(Boolean(token));
  const tasksQ = useTasksQuery(Boolean(token));
  const smartQ = useSmartPlanQuery(Boolean(token) && (tab === 'schedule' || isDesktop));

  const { pauseMutation, resumeMutation, probeMutation } = useGuardMutations();
  const { startTask, stopTask, quickStartBook, patchTask, deleteTask } = useTaskMutations();

  // Prewarm WeRead TLS/VM sidecar once on session start
  useEffect(() => {
    api.prewarm().catch(() => {});
  }, []);

  // Optional query param preview trigger (?drawer=1) for automated screenshot verification
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if ((sp.get('drawer') === '1' || sp.get('sheet') === '1') && booksQ.data?.length && !configTarget) {
      setConfigTarget({ book: booksQ.data[0], runImmediately: false });
    }
  }, [booksQ.data, configTarget]);

  // Desktop-only Cmd/Ctrl+K binding (strictly disabled on touch / mobile viewports)
  useEffect(() => {
    if (!enableDesktopPalette) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enableDesktopPalette]);

  const handleSyncShelfTop = useCallback(async () => {
    setSyncingTop(true);
    try {
      const books = await api.syncShelf();
      queryClient.setQueryData(queryKeys.books, books);
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.show(`书架同步完成，共 ${books.length} 本`, 'ok');
    } catch (err) {
      toast.show((err as Error).message || '同步失败', 'error');
    } finally {
      setSyncingTop(false);
    }
  }, [toast]);

  const handleLogoutPanel = useCallback(() => {
    setAuthToken('');
    clearCacheSeeds();
    queryClient.clear();
    onLoggedOut();
  }, [onLoggedOut]);

  const dash = dashQ.data;
  const g = dash?.guard;
  const isMuted = Boolean(g?.muted);
  const isYielding = Boolean(g?.muted || g?.phone_active);
  const hasActiveDock = Boolean(dash?.running_tasks?.length);

  const navItems: Array<{ id: NavTab; label: string; mobileLabel: string; icon: typeof ChartBar; desktopOnly?: boolean }> = [
    { id: 'dashboard', label: '总览看板', mobileLabel: '总览', icon: ChartBar },
    { id: 'shelf', label: '我的书架', mobileLabel: '书架', icon: BookOpen },
    { id: 'schedule', label: '自动排程', mobileLabel: '排程', icon: CalendarBlank },
    { id: 'logs', label: '执行记录', mobileLabel: '记录', icon: ClockCounterClockwise, desktopOnly: true },
    { id: 'settings', label: '账号与设置', mobileLabel: '我的', icon: Gear },
  ];

  const pageTitle = navItems.find((x) => x.id === tab)?.label || '总览看板';

  return (
    <div className="flex min-h-[100dvh]">
      {/* Desktop Hairline Left Sidebar (228px) */}
      <aside
        className="hairline-r sticky top-0 hidden h-[100dvh] w-[228px] shrink-0 flex-col p-3.5 lg:flex"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        <div className="hairline-b flex items-center gap-2.5 px-2 pb-3.5">
          <img src="/static/shared/brand-icon.svg" alt="wxread-auto" className="h-8 w-8 rounded-lg" />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold tracking-tight">wxread-auto</div>
            <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
              云端自动阅读工作台
            </div>
          </div>
        </div>

        <nav className="mt-3 flex flex-1 flex-col gap-0.5" aria-label="主导航">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left text-[13.5px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                }}
              >
                <Icon size={17} weight={active ? 'fill' : 'regular'} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: Account + Service Status */}
        <div className="hairline-t space-y-2.5 pt-3">
          <button
            type="button"
            onClick={() => setTab('settings')}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-1 py-1 text-left transition-colors hover:opacity-85"
          >
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {dash?.account?.avatar ? (
                <img src={dash.account.avatar} alt={dash.account.name} className="h-full w-full object-cover" />
              ) : (
                (dash?.account?.name || '未').slice(0, 1)
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-medium" style={{ color: 'var(--ink-primary)' }}>
                {dash?.account?.name || '未绑定账号'}
              </div>
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${sseLive ? 'live-dot' : ''}`}
                  style={{ backgroundColor: dash?.wrpa_ok !== false ? 'var(--ok)' : 'var(--danger)' }}
                />
                <span>{sseLive ? '实时同步' : '自动刷新'}</span>
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Single-line Topbar (56px desktop, 52px mobile) */}
        <header
          className="hairline-b sticky top-0 flex h-[54px] items-center justify-between gap-2 px-3.5 backdrop-blur-md lg:h-[56px] lg:px-6"
          style={{ backgroundColor: 'var(--glass)', zIndex: 'var(--z-sticky)' }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/static/shared/brand-icon.svg" alt="wxread-auto" className="h-7 w-7 rounded-lg lg:hidden" />
            <h1 className="m-0 truncate text-[16px] font-semibold tracking-tight">{pageTitle}</h1>
            {dash && (
              <span
                className="font-mono-num hidden rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
              >
                目标 {fmtDurationHours(dash.daily_goal_minutes)}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
            {/* Desktop-only search launcher (never rendered on mobile touch) */}
            {enableDesktopPalette && (
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="ctrl-btn ctrl-btn-secondary h-8 w-[196px] justify-between px-2.5 text-[12px]"
                style={{ color: 'var(--ink-tertiary)' }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <MagnifyingGlass size={14} />
                  快速搜书或操作
                </span>
                <kbd
                  className="font-mono-num rounded border px-1 py-0.5 text-[10px]"
                  style={{ borderColor: 'var(--border-hairline)', color: 'var(--ink-tertiary)' }}
                >
                  Ctrl K
                </kbd>
              </button>
            )}

            {/* Pause / Resume Button */}
            <button
              type="button"
              onClick={() => (isMuted ? resumeMutation.mutate() : setPauseOpen(true))}
              className={`ctrl-btn h-8 px-2.5 text-[12px] ${isYielding ? 'ctrl-btn-warn' : 'ctrl-btn-secondary'}`}
            >
              {isMuted ? <Play size={13} weight="fill" /> : <Pause size={13} weight="fill" />}
              <span>{isMuted ? '已暂停 · 恢复' : '暂停挂机'}</span>
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="ctrl-btn ctrl-btn-secondary h-8 w-8 p-0"
              aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            {/* Desktop top Sync button */}
            <button
              type="button"
              disabled={syncingTop}
              onClick={handleSyncShelfTop}
              className="ctrl-btn ctrl-btn-secondary hidden h-8 px-2.5 text-[12px] lg:inline-flex"
            >
              <ArrowsClockwise size={14} className={syncingTop ? 'animate-spin' : ''} />
              同步书架
            </button>

            {/* Only show clean text action when WeRead account is not bound */}
            {dash && !dash.account && (
              <button
                type="button"
                onClick={() => setQrState({ open: true, reauth: false })}
                className="ctrl-btn ctrl-btn-primary h-8 px-2.5 text-[12px]"
              >
                绑定账号
              </button>
            )}
          </div>
        </header>

        {/* Default Password Warning */}
        {dash?.is_default_password && (
          <div
            className="hairline-b flex items-center justify-between gap-3 px-4 py-2 text-[12px] lg:px-6"
            style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
          >
            <span>当前仍在使用默认管理密码，部署公网前建议前往设置修改密码。</span>
            <button type="button" onClick={() => setTab('settings')} className="ctrl-btn ctrl-btn-secondary h-6 px-2 text-[11px]">
              去修改
            </button>
          </div>
        )}

        {/* Active Page */}
        <main
          className={`flex-1 px-3.5 pt-4 lg:px-6 lg:pt-6 ${hasActiveDock ? 'pb-36 lg:pb-24' : 'pb-24 lg:pb-10'}`}
        >
          <Suspense fallback={<DashboardSkeleton />}>
            {tab === 'dashboard' && (
              <DashboardPage
                dashboard={dash}
                fetchedAt={dashQ.dataUpdatedAt || Date.now()}
                stats={statsQ.data}
                tasks={tasksQ.data || []}
                books={booksQ.data || []}
                onSwitchTab={setTab}
                onStartTask={(id) => startTask.mutate(id)}
                onStopTask={(id) => stopTask.mutate(id)}
                onQuickStartBook={(b) => quickStartBook.mutate(b)}
                onOpenBookDetail={(bid) => setDetailBookId(bid)}
                onResume={() => resumeMutation.mutate()}
                onProbe={() => probeMutation.mutate()}
                probing={probeMutation.isPending}
                onOpenQr={(reauth) => setQrState({ open: true, reauth })}
              />
            )}
            {tab === 'shelf' && (
              <ShelfPage
                books={booksQ.data || []}
                runningTasks={dash?.running_tasks || []}
                tasks={tasksQ.data || []}
                loading={booksQ.isLoading}
                onQuickStart={(b) => quickStartBook.mutate(b)}
                onStopTask={(id) => stopTask.mutate(id)}
                onConfigure={(b) => setConfigTarget({ book: b, runImmediately: true })}
                onOpenDetail={(bid) => setDetailBookId(bid)}
              />
            )}
            {tab === 'schedule' && (
              <SchedulePage
                smartPlan={smartQ.data}
                tasks={tasksQ.data || []}
                loading={smartQ.isLoading && tasksQ.isLoading}
                onStartTask={(id) => startTask.mutate(id)}
                onStopTask={(id) => stopTask.mutate(id)}
                onPatchTask={(id, body) => patchTask.mutate({ id, body })}
                onDeleteTask={(id) => deleteTask.mutate(id)}
                onEditTask={(t) => setConfigTarget({ task: t })}
                onGoShelf={() => setTab('shelf')}
              />
            )}
            {tab === 'logs' && <LogsPage onOpenBookDetail={(bid) => setDetailBookId(bid)} />}
            {tab === 'settings' && (
              <SettingsPage
                dashboard={dash}
                theme={theme}
                onSetTheme={setTheme}
                onOpenQr={(reauth) => setQrState({ open: true, reauth })}
                onLogoutPanel={handleLogoutPanel}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Persistent Cross-Tab Live Reading Dock */}
      <LiveReadingDock
        dashboard={dash}
        fetchedAt={dashQ.dataUpdatedAt || Date.now()}
        onStop={(id) => stopTask.mutate(id)}
        onOpenPause={() => setPauseOpen(true)}
        onResume={() => resumeMutation.mutate()}
        onJumpDashboard={() => setTab('dashboard')}
      />

      {/* Mobile Pure-Touch Bottom Navigation Bar (4 thumb-zone tabs) */}
      <nav
        className="hairline-t fixed right-0 bottom-0 left-0 flex h-[60px] items-center justify-around backdrop-blur-md lg:hidden"
        style={{
          backgroundColor: 'var(--dock-bg)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          zIndex: 'var(--z-sticky)',
        }}
        aria-label="底部导航"
      >
        {navItems
          .filter((x) => !x.desktopOnly)
          .map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 border-0 bg-transparent py-1.5"
                style={{ color: active ? 'var(--accent)' : 'var(--ink-secondary)' }}
              >
                <Icon size={20} weight={active ? 'fill' : 'regular'} />
                <span className="text-[11px] font-medium">{item.mobileLabel}</span>
              </button>
            );
          })}
      </nav>

      {/* Modals & Sheets */}
      <PauseDurationSheet
        open={pauseOpen}
        onClose={() => setPauseOpen(false)}
        onSelect={(minutes) => pauseMutation.mutate(minutes)}
      />

      <BookConfigSheet
        target={configTarget}
        onClose={() => setConfigTarget(null)}
        onSaved={(started) => {
          if (started) setTab('dashboard');
        }}
      />

      <BookDetailDrawer
        bookId={detailBookId}
        onClose={() => setDetailBookId(null)}
        onQuickStart={(b) => quickStartBook.mutate(b)}
        onConfigure={(b, existing) => setConfigTarget(existing ? { task: existing, book: b } : { book: b, runImmediately: true })}
      />

      <QrLoginModal
        open={qrState.open}
        reauth={qrState.reauth}
        onClose={() => setQrState({ open: false, reauth: false })}
      />

      {/* Desktop-only Command Palette (zero bundle/DOM cost on mobile touch) */}
      {enableDesktopPalette && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            books={booksQ.data || []}
            theme={theme}
            isMuted={isMuted}
            onSwitchTab={setTab}
            onQuickStartBook={(b) => {
              quickStartBook.mutate(b);
              setTab('dashboard');
            }}
            onToggleTheme={toggleTheme}
            onSyncShelf={handleSyncShelfTop}
            onOpenQr={() => setQrState({ open: true, reauth: Boolean(dash?.account) })}
            onOpenPause={() => setPauseOpen(true)}
            onResume={() => resumeMutation.mutate()}
          />
        </Suspense>
      )}
    </div>
  );
}

export function App() {
  const [token, setToken] = useState(() => getAuthToken());

  useEffect(() => {
    return onAuthExpired(() => setToken(''));
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            {token ? (
              <WorkspaceShell token={token} onLoggedOut={() => setToken('')} />
            ) : (
              <LoginPage onSuccess={(tok) => setToken(tok)} />
            )}
          </ToastProvider>
        </QueryClientProvider>
      </LazyMotion>
    </MotionConfig>
  );
}

export default App;
