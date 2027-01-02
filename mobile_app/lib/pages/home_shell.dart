import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../state/app_store.dart';
import '../widgets/live_reading_dock.dart';
import '../widgets/motion.dart';
import '../widgets/permission_onboarding_sheet.dart';
import 'dashboard_page.dart';
import 'planner_page.dart';
import 'settings_page.dart';
import 'shelf_page.dart';

class HomeShell extends StatefulWidget {
  final AppStore store;

  const HomeShell({super.key, required this.store});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> with WidgetsBindingObserver {
  int _index = 0;
  bool _onboardingPrompted = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scheduleOnboardingIfNeeded();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      widget.store.onAppResumed();
    }
  }

  @override
  void didUpdateWidget(covariant HomeShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    _scheduleOnboardingIfNeeded();
  }

  void _scheduleOnboardingIfNeeded() {
    if (_onboardingPrompted) return;
    if (!widget.store.needsPermissionOnboarding) return;
    _onboardingPrompted = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !widget.store.needsPermissionOnboarding) return;
      showModalBottomSheet<bool>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (_) => PermissionOnboardingSheet(store: widget.store),
      );
    });
  }

  Future<void> _openPauseSheet() async {
    HapticFeedback.lightImpact();
    await showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      builder: (_) => PauseDurationSheet(
        onSelect: (minutes) async {
          try {
            await widget.store.pauseAutoReading(minutes: minutes);
            if (mounted) {
              final label = minutes == 0
                  ? '已暂停挂机，直到你手动恢复'
                  : (minutes >= 60 ? '已暂停挂机 ${minutes ~/ 60} 小时' : '已暂停挂机 $minutes 分钟');
              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(label)));
            }
          } catch (e) {
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('操作失败：$e')));
            }
          }
        },
      ),
    );
  }

  Future<void> _handlePauseOrResume(bool isMuted) async {
    if (isMuted) {
      HapticFeedback.mediumImpact();
      try {
        await widget.store.resumeAutoReading();
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('已恢复云端自动挂机')),
          );
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('恢复失败：$e')));
        }
      }
      return;
    }
    await _openPauseSheet();
  }

  @override
  Widget build(BuildContext context) {
    final g = widget.store.dashboard?.guard;
    final isMuted = g?.muted == true;
    final isYield = g?.isYielding == true;
    final dash = widget.store.dashboard;
    final accountAlert = dash != null && (dash.account == null || dash.account!.status != 'valid');
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final tealCol = isDark ? AppColors.darkTeal : AppColors.lightTeal;
    final mutedCol = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    const titles = ['阅读总览', '我的书架', '自动排程', '我的'];

    final pages = [
      DashboardPage(store: widget.store, onSwitchTab: (i) => setState(() => _index = i)),
      ShelfPage(store: widget.store),
      PlannerPage(store: widget.store),
      SettingsPage(store: widget.store),
    ];

    return Scaffold(
      appBar: AppBar(
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Container(height: 1, color: borderCol),
        ),
        title: Row(
          children: [
            const BrandLogoBadge(size: 30, radius: 8),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titles[_index], style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, letterSpacing: -0.2)),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.store.sseConnected) ...[
                      BreathingDot(color: tealCol, size: 6),
                      const SizedBox(width: 4),
                    ],
                    Text(
                      widget.store.sseConnected ? '实时同步' : '自动刷新',
                      style: TextStyle(fontSize: 10.5, color: widget.store.sseConnected ? tealCol : mutedCol),
                    ),
                  ],
                ),
              ],
            ),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Material(
              color: isMuted ? warnCol.withValues(alpha: 0.14) : Colors.transparent,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(999),
                side: BorderSide(color: isMuted ? warnCol.withValues(alpha: 0.45) : borderCol),
              ),
              child: InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: () => _handlePauseOrResume(isMuted),
                child: SizedBox(
                  height: 30,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          isMuted
                              ? Icons.play_arrow_rounded
                              : (isYield ? Icons.pause_circle_filled_rounded : Icons.pause_rounded),
                          size: 14,
                          color: isMuted || isYield ? warnCol : okCol,
                        ),
                        const SizedBox(width: 4),
                        Text(
                          isMuted ? '恢复挂机' : '暂停挂机',
                          style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          IconButton(
            tooltip: '切换浅色/深色',
            icon: Icon(isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined, size: 20),
            onPressed: () {
              HapticFeedback.selectionClick();
              widget.store.toggleLightDark(context);
            },
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 200),
              switchInCurve: Curves.easeOutCubic,
              switchOutCurve: Curves.easeInCubic,
              transitionBuilder: (child, animation) => FadeTransition(opacity: animation, child: child),
              child: KeyedSubtree(key: ValueKey<int>(_index), child: pages[_index]),
            ),
          ),
          LiveReadingDock(
            store: widget.store,
            onJumpDashboard: () => setState(() => _index = 0),
            onOpenPauseSheet: _openPauseSheet,
          ),
        ],
      ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol, width: 1))),
        child: NavigationBar(
          selectedIndex: _index,
          onDestinationSelected: (i) {
            if (i != _index) {
              HapticFeedback.selectionClick();
              setState(() => _index = i);
            }
          },
          destinations: [
            const NavigationDestination(icon: Icon(Icons.bar_chart_outlined), selectedIcon: Icon(Icons.bar_chart_rounded), label: '总览'),
            const NavigationDestination(icon: Icon(Icons.menu_book_outlined), selectedIcon: Icon(Icons.menu_book_rounded), label: '书架'),
            const NavigationDestination(icon: Icon(Icons.schedule_outlined), selectedIcon: Icon(Icons.schedule_rounded), label: '排程'),
            NavigationDestination(
              icon: _accountIcon(Icons.person_outline_rounded, accountAlert, warnCol),
              selectedIcon: _accountIcon(Icons.person_rounded, accountAlert, warnCol),
              label: '我的',
            ),
          ],
        ),
      ),
    );
  }

  Widget _accountIcon(IconData icon, bool showBadge, Color badgeColor) {
    if (!showBadge) return Icon(icon);
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Icon(icon),
        Positioned(
          right: -2,
          top: -1,
          child: Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(shape: BoxShape.circle, color: badgeColor),
          ),
        ),
      ],
    );
  }
}
