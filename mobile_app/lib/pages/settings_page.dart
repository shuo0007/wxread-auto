import 'package:flutter/material.dart';
import '../core/native_guard.dart';
import '../core/theme.dart';
import '../state/app_store.dart';

class SettingsPage extends StatefulWidget {
  final AppStore store;

  const SettingsPage({super.key, required this.store});

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      widget.store.refreshNativeGuardStatus();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.store.telemetry;
    final wrpa = (t['wrpa'] as Map<String, dynamic>?) ?? const {};
    final db = (t['db'] as Map<String, dynamic>?) ?? const {};
    final cache = (t['chapter_cache'] as Map<String, dynamic>?) ?? const {};

    return RefreshIndicator(
      onRefresh: () async {
        await widget.store.refreshNativeGuardStatus();
        await widget.store.refreshTelemetryAndSettings();
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
        children: [
          // Android Native Foreground Guard Card
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Android 原生在读守卫（核心零冲突）', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  const SizedBox(height: 4),
                  const Text(
                    '通过 Android UsageStatsManager 监听「微信读书」App 前台状态：一旦打开微信读书，2 秒内通知服务端静默避让；退出后按冷却期自动续刷。同时支持系统下拉控制中心添加「wxread 避让」快捷磁贴。',
                    style: TextStyle(fontSize: 12, color: Colors.grey),
                  ),
                  const SizedBox(height: 10),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      widget.store.hasUsagePerm ? Icons.check_circle_outline : Icons.warning_amber_rounded,
                      color: widget.store.hasUsagePerm ? AppColors.lightOk : AppColors.lightWarn,
                    ),
                    title: Text(widget.store.hasUsagePerm ? '使用情况访问权限：已授权' : '使用情况访问权限：未授权'),
                    trailing: OutlinedButton(
                      onPressed: NativeGuardBridge.openUsageSettings,
                      child: const Text('去授权'),
                    ),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('开启前台常驻守卫服务', style: TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text(widget.store.nativeGuardRunning ? '正在后台实时监听 com.tencent.weread' : '已关闭'),
                    value: widget.store.nativeGuardRunning,
                    onChanged: (v) async {
                      final ok = await widget.store.toggleNativeGuard(v);
                      if (!ok && v && context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('请先在系统设置中授予「使用情况访问权限」后再开启')),
                        );
                      }
                    },
                  ),
                ],
              ),
            ),
          ),

          // Theme & Appearance
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('主题外观（宣纸墨韵）', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                  const SizedBox(height: 10),
                  SegmentedButton<ThemeMode>(
                    segments: const [
                      ButtonSegment(value: ThemeMode.system, label: Text('跟随系统')),
                      ButtonSegment(value: ThemeMode.light, label: Text('宣纸浅色')),
                      ButtonSegment(value: ThemeMode.dark, label: Text('曜石深色')),
                    ],
                    selected: {widget.store.themeMode},
                    onSelectionChanged: (s) => widget.store.setThemeMode(s.first),
                  ),
                ],
              ),
            ),
          ),

          // Telemetry Card
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('服务端性能遥测', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      _metricChip('WRPA P95', '${((wrpa['p95_ms'] as num?) ?? 0).toStringAsFixed(1)} ms'),
                      _metricChip('SQLite P95', '${((db['p95_ms'] as num?) ?? 0).toStringAsFixed(2)} ms'),
                      _metricChip('缓存命中', '${((cache['hit_rate_pct'] as num?) ?? 0).toStringAsFixed(0)}%'),
                      _metricChip('SSE 订阅', '${t['sse_subscribers'] ?? 0}'),
                    ],
                  ),
                ],
              ),
            ),
          ),

          // Server Info & Logout
          Card(
            child: ListTile(
              title: const Text('当前连接服务器', style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(widget.store.api.cleanBase),
              trailing: TextButton(
                onPressed: widget.store.logout,
                child: const Text('退出登录', style: TextStyle(color: AppColors.lightDanger)),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _metricChip(String label, String val) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(10),
          color: Theme.of(context).colorScheme.surfaceContainerHighest.withValues(alpha: 0.5),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: const TextStyle(fontSize: 11, color: Colors.grey)),
            Text(val, style: tabularText.copyWith(fontSize: 14, fontWeight: FontWeight.w700)),
          ],
        ),
      );
}
