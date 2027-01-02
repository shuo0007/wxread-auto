import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../state/app_store.dart';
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

  @override
  Widget build(BuildContext context) {
    final g = widget.store.dashboard?.guard;
    final isMuted = g?.muted == true;
    final isYield = g?.isYielding == true;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final titles = const ['阅读看板', '我的书架', '智能配时', '系统设置'];

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(9),
                gradient: const LinearGradient(colors: [Color(0xFF1664FF), Color(0xFF3B82F6)]),
              ),
              alignment: Alignment.center,
              child: const Text('书', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15)),
            ),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titles[_index], style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                Text(
                  widget.store.sseConnected ? 'SSE 实时推送' : '后台同步中',
                  style: TextStyle(
                    fontSize: 10,
                    color: widget.store.sseConnected ? (isDark ? AppColors.darkTeal : AppColors.lightTeal) : Colors.grey,
                  ),
                ),
              ],
            ),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: ActionChip(
              avatar: Icon(
                isYield ? Icons.pause_circle_filled : Icons.menu_book_rounded,
                size: 16,
                color: isYield ? AppColors.lightWarn : AppColors.lightOk,
              ),
              label: Text(isMuted ? '避让中' : '我在看书', style: const TextStyle(fontSize: 12)),
              onPressed: () async {
                try {
                  await widget.store.toggleGuardMute();
                } catch (e) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('切换失败: $e')));
                  }
                }
              },
            ),
          ),
          IconButton(
            tooltip: '切换浅色/深色',
            icon: Icon(isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined),
            onPressed: () => widget.store.toggleLightDark(context),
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
      body: IndexedStack(
        index: _index,
        children: [
          DashboardPage(store: widget.store, onSwitchTab: (i) => setState(() => _index = i)),
          ShelfPage(store: widget.store),
          PlannerPage(store: widget.store),
          SettingsPage(store: widget.store),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard_outlined), selectedIcon: Icon(Icons.dashboard_rounded), label: '看板'),
          NavigationDestination(icon: Icon(Icons.menu_book_outlined), selectedIcon: Icon(Icons.menu_book_rounded), label: '书架'),
          NavigationDestination(icon: Icon(Icons.schedule_outlined), selectedIcon: Icon(Icons.schedule_rounded), label: '配时'),
          NavigationDestination(icon: Icon(Icons.tune_outlined), selectedIcon: Icon(Icons.tune_rounded), label: '设置'),
        ],
      ),
    );
  }
}
