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
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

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
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          // 1. Background Permissions & Boot Keep-Alive
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text('后台权限与防杀保活', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14.5)),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: (p.allGranted ? okCol : warnCol).withValues(alpha: 0.12),
                        ),
                        child: Text(
                          p.allGranted ? '全部就绪' : '已授权 ${p.grantedCount}/3',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: p.allGranted ? okCol : warnCol),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '授权后打开微信读书即自动暂停挂机、退出后自动恢复；支持在下拉控制中心添加「自动刷读」快捷开关。',
                    style: TextStyle(fontSize: 12, color: muted),
                  ),
                  const SizedBox(height: 8),
                  _permRow(
                    granted: p.notification,
                    okCol: okCol,
                    warnCol: warnCol,
                    title: '状态栏提醒权限',
                    onTap: () async {
                      await NativeGuardBridge.requestNotificationPermission();
                      await widget.store.refreshPermissions();
                    },
                  ),
                  _permRow(
                    granted: p.batteryIgnored,
                    okCol: okCol,
                    warnCol: warnCol,
                    title: '后台无限制运行（电池白名单）',
                    onTap: () async {
                      await NativeGuardBridge.requestIgnoreBatteryOptimizations();
                    },
                  ),
                  _permRow(
                    granted: p.usageAccess,
                    okCol: okCol,
                    warnCol: warnCol,
                    title: '微信读书前台识别权限',
                    onTap: () async {
                      await NativeGuardBridge.openUsageSettings();
                    },
                  ),
                  _permRow(
                    granted: p.accessibilityEnabled,
                    okCol: okCol,
                    warnCol: muted,
                    title: '极速无障碍增强（可选 · 0秒切入识别）',
                    onTap: () async {
                      await NativeGuardBridge.openAccessibilitySettings();
                    },
                  ),
                  if (!p.allGranted) ...[
                    const SizedBox(height: 8),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: _openOnboarding,
                        child: const Text('一键补齐权限（依次点允许）'),
                      ),
                    ),
                  ],
                  const Divider(height: 22),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('开启手机阅读自动检测服务', style: TextStyle(fontWeight: FontWeight.w500, fontSize: 13.5)),
                    subtitle: Text(
                      p.guardRunning ? '后台运行中 · 正在检测微信读书前台状态' : '已关闭',
                      style: TextStyle(fontSize: 12, color: muted),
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
                    title: const Text('开机自动恢复后台守护', style: TextStyle(fontWeight: FontWeight.w500, fontSize: 13.5)),
                    subtitle: Text('手机重启或更新应用后自动重新启动检测服务', style: TextStyle(fontSize: 12, color: muted)),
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

          // 2. Theme
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('外观主题', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                  const SizedBox(height: 10),
                  SegmentedButton<ThemeMode>(
                    segments: const [
                      ButtonSegment(value: ThemeMode.system, label: Text('跟随系统')),
                      ButtonSegment(value: ThemeMode.light, label: Text('浅色模式')),
                      ButtonSegment(value: ThemeMode.dark, label: Text('深色模式')),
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

          // 3. Server Info
          Card(
            child: ListTile(
              title: const Text('当前连接服务器', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
              subtitle: Text(widget.store.api.cleanBase, style: tabularText.copyWith(fontSize: 12, color: muted)),
              trailing: TextButton(
                onPressed: widget.store.logout,
                child: Text('退出登录', style: TextStyle(color: dangerCol)),
              ),
            ),
          ),

          // 4. Collapsed Advanced Diagnostics
          Card(
            clipBehavior: Clip.antiAlias,
            child: ExpansionTile(
              title: const Text('运行诊断（高级）', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
              subtitle: Text('签名耗时、数据库延迟与实时连接状态', style: TextStyle(fontSize: 11.5, color: muted)),
              childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      _metricChip(context, '签名耗时 P95', '${((wrpa['p95_ms'] as num?) ?? 0).toStringAsFixed(1)} ms', muted),
                      _metricChip(context, '存储延迟 P95', '${((db['p95_ms'] as num?) ?? 0).toStringAsFixed(2)} ms', muted),
                      _metricChip(context, '章节缓存命中', '${((cache['hit_rate_pct'] as num?) ?? 0).toStringAsFixed(0)}%', muted),
                      _metricChip(context, '实时订阅连接', '${t['sse_subscribers'] ?? 0}', muted),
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
    required Color okCol,
    required Color warnCol,
    required String title,
    required VoidCallback onTap,
  }) {
    return ListTile(
      dense: true,
      contentPadding: EdgeInsets.zero,
      leading: Icon(
        granted ? Icons.check_circle_rounded : Icons.error_outline_rounded,
        size: 19,
        color: granted ? okCol : warnCol,
      ),
      title: Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500)),
      trailing: granted
          ? Text('已允许', style: TextStyle(color: okCol, fontSize: 12, fontWeight: FontWeight.w600))
          : OutlinedButton(
              style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
              onPressed: onTap,
              child: const Text('去允许', style: TextStyle(fontSize: 12)),
            ),
    );
  }

  Widget _metricChip(BuildContext context, String label, String val, Color muted) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(8),
          color: Theme.of(context).brightness == Brightness.dark ? AppColors.darkSoft : AppColors.lightSoft,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: TextStyle(fontSize: 11, color: muted)),
            Text(val, style: tabularText.copyWith(fontSize: 13.5, fontWeight: FontWeight.w600)),
          ],
        ),
      );
}
