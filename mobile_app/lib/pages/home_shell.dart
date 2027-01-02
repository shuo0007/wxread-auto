import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../state/app_store.dart';
import '../widgets/motion.dart';
import '../widgets/permission_onboarding_sheet.dart';
import '../widgets/qr_login_dialog.dart';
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

class _HomeShellState extends State<HomeShell> {
  int _index = 0;
  bool _onboardingPrompted = false;

  @override
  void initState() {
    super.initState();
    _scheduleOnboardingIfNeeded();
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
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('恢复失败：$e')),
          );
        }
      }
      return;
    }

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

  @override
  Widget build(BuildContext context) {
    final g = widget.store.dashboard?.guard;
    final isMuted = g?.muted == true;
    final isYield = g?.isYielding == true;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const titles = ['阅读总览', '我的书架', '自动排程', '我的'];

    final pages = [
      DashboardPage(store: widget.store, onSwitchTab: (i) => setState(() => _index = i)),
      ShelfPage(store: widget.store),
      PlannerPage(store: widget.store),
      SettingsPage(store: widget.store),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const BrandLogoBadge(size: 32, radius: 9),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titles[_index], style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.store.sseConnected) ...[
                      BreathingDot(
                        color: isDark ? AppColors.darkTeal : AppColors.lightTeal,
                        size: 6,
                      ),
                      const SizedBox(width: 4),
                    ],
                    Text(
                      widget.store.sseConnected ? '实时同步' : '自动刷新',
                      style: TextStyle(
                        fontSize: 10.5,
                        color: widget.store.sseConnected
                            ? (isDark ? AppColors.darkTeal : AppColors.lightTeal)
                            : Colors.grey,
                      ),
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
            child: ActionChip(
              backgroundColor: isMuted
                  ? AppColors.lightWarn.withValues(alpha: isDark ? 0.22 : 0.16)
                  : null,
              side: isMuted
                  ? BorderSide(color: AppColors.lightWarn.withValues(alpha: 0.55))
                  : null,
              avatar: Icon(
                isMuted
                    ? Icons.play_circle_filled_rounded
                    : (isYield ? Icons.pause_circle_filled_rounded : Icons.pause_circle_outline_rounded),
                size: 16,
                color: isMuted || isYield ? AppColors.lightWarn : AppColors.lightOk,
              ),
              label: Text(
                isMuted ? '已暂停 · 恢复' : '暂停挂机',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: isMuted ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
              onPressed: () => _handlePauseOrResume(isMuted),
            ),
          ),
          IconButton(
            tooltip: '切换浅色/深色',
            icon: Icon(isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined),
            onPressed: () {
              HapticFeedback.selectionClick();
              widget.store.toggleLightDark(context);
            },
          ),
          IconButton(
            tooltip: '扫码登录/续期',
            icon: const Icon(Icons.qr_code_scanner_rounded),
            onPressed: () => showDialog(
              context: context,
              builder: (_) => QrLoginDialog(store: widget.store),
            ),
          ),
        ],
      ),
      body: AnimatedSwitcher(
        duration: const Duration(milliseconds: 220),
        switchInCurve: Curves.easeOutCubic,
        switchOutCurve: Curves.easeInCubic,
        transitionBuilder: (child, animation) => FadeTransition(
          opacity: animation,
          child: SlideTransition(
            position: Tween<Offset>(
              begin: const Offset(0, 0.015),
              end: Offset.zero,
            ).animate(animation),
            child: child,
          ),
        ),
        child: KeyedSubtree(
          key: ValueKey<int>(_index),
          child: pages[_index],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) {
          if (i != _index) {
            HapticFeedback.selectionClick();
            setState(() => _index = i);
          }
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard_rounded),
            label: '总览',
          ),
          NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book_rounded),
            label: '书架',
          ),
          NavigationDestination(
            icon: Icon(Icons.schedule_outlined),
            selectedIcon: Icon(Icons.schedule_rounded),
            label: '排程',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: '我的',
          ),
        ],
      ),
    );
  }
}
