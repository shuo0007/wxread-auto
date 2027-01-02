import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/native_guard.dart';
import '../core/theme.dart';
import '../state/app_store.dart';
import '../widgets/permission_onboarding_sheet.dart';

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
      widget.store.refreshPermissions();
    }
  }

  void _openOnboarding() {
    showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => PermissionOnboardingSheet(store: widget.store),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.store.permStatus;
    final t = widget.store.telemetry;
    final wrpa = (t['wrpa'] as Map<String, dynamic>?) ?? const {};
    final db = (t['db'] as Map<String, dynamic>?) ?? const {};
    final cache = (t['chapter_cache'] as Map<String, dynamic>?) ?? const {};

    return RefreshIndicator(
      onRefresh: () async {
        await widget.store.refreshPermissions();
        await widget.store.refreshTelemetryAndSettings();
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
        children: [
          // 1. Permissions & Background Keep-Alive Card
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text('后台权限与防杀保活', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                      ),
                      Chip(
                        label: Text(
                          p.allGranted ? '已全部就绪' : '已授权 ${p.grantedCount}/3',
                          style: const TextStyle(fontSize: 11),
                        ),
                        visualDensity: VisualDensity.compact,
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    '授权后打开微信读书即自动暂停挂机、退出后自动恢复；支持在系统下拉控制中心添加「自动刷读」快捷开关。',
                    style: TextStyle(fontSize: 12, color: Colors.grey),
                  ),
                  const SizedBox(height: 8),
                  _permRow(
                    granted: p.notification,
                    title: '状态栏提醒权限',
                    onTap: () async {
                      await NativeGuardBridge.requestNotificationPermission();
                      await widget.store.refreshPermissions();
                    },
                  ),
                  _permRow(
                    granted: p.batteryIgnored,
                    title: '后台无限制运行（电池白名单）',
                    onTap: () async {
                      await NativeGuardBridge.requestIgnoreBatteryOptimizations();
                    },
                  ),
                  _permRow(
                    granted: p.usageAccess,
                    title: '微信读书前台识别权限',
                    onTap: () async {
                      await NativeGuardBridge.openUsageSettings();
                    },
                  ),
                  if (!p.allGranted) ...[
                    const SizedBox(height: 8),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.tonal(
                        onPressed: _openOnboarding,
                        child: const Text('一键补齐权限（依次点允许）'),
                      ),
                    ),
                  ],
                  const Divider(height: 22),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('开启手机阅读自动检测服务', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                    subtitle: Text(
                      p.guardRunning ? '后台运行中 · 正在检测微信读书前台状态' : '已关闭',
                      style: const TextStyle(fontSize: 12),
                    ),
                    value: p.guardRunning,
                    onChanged: (v) async {
                      HapticFeedback.lightImpact();
                      final ok = await widget.store.toggleNativeGuard(v);
                      if (!ok && v && context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('请先授予「微信读书前台识别权限」后再开启')),
                        );
                      }
                    },
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('开机自动恢复后台守护', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                    subtitle: const Text('手机重启或更新应用后自动重新启动检测服务', style: TextStyle(fontSize: 12)),
                    value: p.autoStartEnabled,
                    onChanged: (v) async {
                      HapticFeedback.selectionClick();
                      await widget.store.setAutoStartGuard(v);
                    },
                  ),
                ],
              ),
            ),
          ),

          // 2. Theme & Appearance
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('外观主题', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                  const SizedBox(height: 10),
                  SegmentedButton<ThemeMode>(
                    segments: const [
                      ButtonSegment(value: ThemeMode.system, label: Text('跟随系统')),
                      ButtonSegment(value: ThemeMode.light, label: Text('宣纸浅色')),
                      ButtonSegment(value: ThemeMode.dark, label: Text('曜石深色')),
                    ],
                    selected: {widget.store.themeMode},
                    onSelectionChanged: (s) {
                      HapticFeedback.selectionClick();
                      widget.store.setThemeMode(s.first);
                    },
                  ),
                ],
              ),
            ),
          ),

          // 3. Server Info & Logout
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

          // 4. Collapsed Advanced Diagnostics (WRPA/SQLite/Cache/SSE tucked away)
          Card(
            clipBehavior: Clip.antiAlias,
            child: ExpansionTile(
              title: const Text('运行诊断（高级）', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
              subtitle: const Text('云端签名耗时、数据库延迟与实时连接状态', style: TextStyle(fontSize: 11.5, color: Colors.grey)),
              childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      _metricChip('签名耗时 P95', '${((wrpa['p95_ms'] as num?) ?? 0).toStringAsFixed(1)} ms'),
                      _metricChip('存储延迟 P95', '${((db['p95_ms'] as num?) ?? 0).toStringAsFixed(2)} ms'),
                      _metricChip('章节缓存命中', '${((cache['hit_rate_pct'] as num?) ?? 0).toStringAsFixed(0)}%'),
                      _metricChip('实时订阅连接', '${t['sse_subscribers'] ?? 0}'),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _permRow({
    required bool granted,
    required String title,
    required VoidCallback onTap,
  }) {
    return ListTile(
      dense: true,
      contentPadding: EdgeInsets.zero,
      leading: Icon(
        granted ? Icons.check_circle_rounded : Icons.error_outline_rounded,
        size: 20,
        color: granted ? AppColors.lightOk : AppColors.lightWarn,
      ),
      title: Text(title, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
      trailing: granted
          ? const Text('已允许', style: TextStyle(color: AppColors.lightOk, fontSize: 12, fontWeight: FontWeight.w600))
          : OutlinedButton(
              style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
              onPressed: onTap,
              child: const Text('去允许'),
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
