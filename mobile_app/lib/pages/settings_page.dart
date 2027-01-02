import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/api_client.dart';
import '../core/native_guard.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/permission_onboarding_sheet.dart';
import '../widgets/qr_login_dialog.dart';
import '../widgets/reading_goals_sheet.dart';

class SettingsPage extends StatefulWidget {
  final AppStore store;

  const SettingsPage({super.key, required this.store});

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> with WidgetsBindingObserver {
  bool _permExpanded = false;
  bool _diagExpanded = false;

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

  void _openQr({required bool reauth}) {
    HapticFeedback.selectionClick();
    showDialog(
      context: context,
      builder: (_) => QrLoginDialog(store: widget.store, reauth: reauth),
    );
  }

  void _openReadingGoals() {
    HapticFeedback.selectionClick();
    showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => ReadingGoalsSheet(store: widget.store),
    );
  }

  void _openNodeSwitcher() {
    HapticFeedback.selectionClick();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _ServerNodeSwitcherSheet(store: widget.store),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final surfaceCol = isDark ? AppColors.darkSurface : AppColors.lightSurface;
    final inkCol = isDark ? AppColors.darkInk : AppColors.lightInk;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

    final p = widget.store.permStatus;
    final acct = widget.store.dashboard?.account;
    final t = widget.store.telemetry;
    final wrpa = (t['wrpa'] as Map<String, dynamic>?) ?? const {};
    final db = (t['db'] as Map<String, dynamic>?) ?? const {};
    final cache = (t['chapter_cache'] as Map<String, dynamic>?) ?? const {};
    final showPermDetails = !p.allGranted || _permExpanded;

    final permSummarySub = p.allGranted
        ? (p.accessibilityEnabled ? '4/4 全部就绪（已启 0ms 极速模式）' : '3/3 基础就绪（可点开选配 0ms 无障碍）')
        : '已授权 ${p.grantedCount}/3 项，点开补齐防杀与前台识别';

    return RefreshIndicator(
      onRefresh: () async {
        await widget.store.refreshPermissions();
        await widget.store.refreshDashboard().catchError((_) {});
        await widget.store.refreshTelemetryAndSettings();
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          // 1. Compact WeRead Account Header Card
          Card(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  Container(
                    width: 42,
                    height: 42,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(10),
                      color: primaryCol.withValues(alpha: 0.12),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: acct != null && acct.avatar.isNotEmpty
                        ? Image.network(
                            acct.avatar,
                            fit: BoxFit.cover,
                            errorBuilder: (_, __, ___) => Center(
                              child: Text(
                                acct.name.isNotEmpty ? acct.name.substring(0, 1) : '读',
                                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: primaryCol),
                              ),
                            ),
                          )
                        : Center(
                            child: Text(
                              acct != null && acct.name.isNotEmpty ? acct.name.substring(0, 1) : '未',
                              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: primaryCol),
                            ),
                          ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          acct?.name ?? '尚未绑定微信读书',
                          style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 2),
                        Row(
                          children: [
                            Container(
                              width: 6,
                              height: 6,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: acct == null ? warnCol : (acct.status == 'valid' ? okCol : dangerCol),
                              ),
                            ),
                            const SizedBox(width: 5),
                            Expanded(
                              child: Text(
                                acct == null
                                    ? '扫码登录后自动同步书架与时长'
                                    : (acct.status == 'valid' ? '登录态有效 · 每6小时自动续期' : '登录已失效，请重新扫码'),
                                style: TextStyle(fontSize: 11.5, color: muted),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Material(
                    color: acct == null ? primaryCol : softBg,
                    borderRadius: BorderRadius.circular(8),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(8),
                      onTap: () => _openQr(reauth: acct != null),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                        child: Text(
                          acct == null ? '扫码登录' : '续期',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: acct == null ? Colors.white : inkCol,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),

          // 2. Grouped Guard & Auto-Collapsing Permissions
          Card(
            child: Column(
              children: [
                // Collapsible Permission Summary Row
                InkWell(
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
                  onTap: () {
                    HapticFeedback.selectionClick();
                    setState(() => _permExpanded = !_permExpanded);
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(
                      children: [
                        Icon(
                          p.allGranted ? Icons.verified_user_rounded : Icons.shield_outlined,
                          size: 19,
                          color: p.allGranted ? okCol : warnCol,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('后台保活与权限', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                              const SizedBox(height: 1.5),
                              Text(permSummarySub, style: TextStyle(fontSize: 11.5, color: muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                            ],
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: (p.allGranted ? okCol : warnCol).withValues(alpha: 0.12),
                          ),
                          child: Text(
                            p.allGranted ? '全部就绪' : '${p.grantedCount}/3',
                            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: p.allGranted ? okCol : warnCol),
                          ),
                        ),
                        const SizedBox(width: 4),
                        Icon(showPermDetails ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 18, color: muted),
                      ],
                    ),
                  ),
                ),
                if (showPermDetails)
                  Container(
                    padding: const EdgeInsets.fromLTRB(14, 4, 14, 12),
                    decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                    child: Column(
                      children: [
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
                          onTap: () async => NativeGuardBridge.requestIgnoreBatteryOptimizations(),
                        ),
                        _permRow(
                          granted: p.usageAccess,
                          okCol: okCol,
                          warnCol: warnCol,
                          title: '微信读书前台识别权限',
                          onTap: () async => NativeGuardBridge.openUsageSettings(),
                        ),
                        _permRow(
                          granted: p.accessibilityEnabled,
                          okCol: okCol,
                          warnCol: muted,
                          title: '极速无障碍增强（可选 · 0ms 切入）',
                          onTap: () async => NativeGuardBridge.openAccessibilitySettings(),
                        ),
                        if (!p.allGranted) ...[
                          const SizedBox(height: 6),
                          SizedBox(
                            width: double.infinity,
                            height: 36,
                            child: FilledButton(
                              onPressed: _openOnboarding,
                              child: const Text('一键补齐权限', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),

                // Compact Guard Switch
                Container(
                  decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('手机阅读自动避让', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
                            Text(
                              p.guardRunning ? '后台运行中 · 打开微信读书即暂停' : '已关闭',
                              style: TextStyle(fontSize: 11.5, color: muted),
                            ),
                          ],
                        ),
                      ),
                      Transform.scale(
                        scale: 0.82,
                        child: Switch(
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
                      ),
                    ],
                  ),
                ),

                // Compact Boot Auto-Start Switch
                Container(
                  decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('开机自动恢复守护', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
                            Text('重启或更新应用后自动重启守护服务', style: TextStyle(fontSize: 11.5, color: muted)),
                          ],
                        ),
                      ),
                      Transform.scale(
                        scale: 0.82,
                        child: Switch(
                          value: p.autoStartEnabled,
                          onChanged: (v) async {
                            HapticFeedback.selectionClick();
                            await widget.store.setAutoStartGuard(v);
                          },
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // 3. Preferences & Server Connection (Single-line Theme Switcher — Zero Wrapping!)
          Card(
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: Row(
                    children: [
                      const Text('外观主题', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
                      const Spacer(),
                      Container(
                        height: 30,
                        padding: const EdgeInsets.all(2.5),
                        decoration: BoxDecoration(color: softBg, borderRadius: BorderRadius.circular(8)),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _themePill('自动', ThemeMode.system, surfaceCol, inkCol, muted),
                            _themePill('浅色', ThemeMode.light, surfaceCol, inkCol, muted),
                            _themePill('深色', ThemeMode.dark, surfaceCol, inkCol, muted),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                InkWell(
                  onTap: _openReadingGoals,
                  child: Container(
                    decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('阅读目标与通知', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
                              const SizedBox(height: 1.5),
                              Text(
                                '每日目标 ${fmtDurationHours(widget.store.dashboard?.dailyGoalMinutes ?? 120)} · API Key 与推送告警',
                                style: TextStyle(fontSize: 11.5, color: muted),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                        Icon(Icons.chevron_right_rounded, size: 18, color: muted),
                      ],
                    ),
                  ),
                ),
                InkWell(
                  onTap: _openNodeSwitcher,
                  child: Container(
                    decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const Text('服务器节点', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
                                  const SizedBox(width: 6),
                                  Text(
                                    '共 ${widget.store.profiles.length} 个 · 点此切换',
                                    style: TextStyle(fontSize: 11, color: primaryCol, fontWeight: FontWeight.w500),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 1.5),
                              Text(
                                widget.store.api.cleanBase,
                                style: tabularText.copyWith(fontSize: 11.5, color: muted),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        Material(
                          color: dangerCol.withValues(alpha: 0.10),
                          borderRadius: BorderRadius.circular(7),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(7),
                            onTap: widget.store.logout,
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              child: Text('退出登录', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: dangerCol)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),

          // 4. Collapsed Advanced Diagnostics
          Card(
            child: Column(
              children: [
                InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () {
                    HapticFeedback.selectionClick();
                    setState(() => _diagExpanded = !_diagExpanded);
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(
                      children: [
                        const Expanded(
                          child: Text('运行诊断', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500)),
                        ),
                        Text(
                          '签名 P95 ${((wrpa['p95_ms'] as num?) ?? 0).toStringAsFixed(0)}ms',
                          style: tabularText.copyWith(fontSize: 11.5, color: muted),
                        ),
                        const SizedBox(width: 4),
                        Icon(_diagExpanded ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 18, color: muted),
                      ],
                    ),
                  ),
                ),
                if (_diagExpanded)
                  Container(
                    padding: const EdgeInsets.fromLTRB(14, 10, 14, 14),
                    decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                    child: Row(
                      children: [
                        Expanded(child: _diagCell('签名 P95', '${((wrpa['p95_ms'] as num?) ?? 0).toStringAsFixed(1)}ms', softBg, muted)),
                        const SizedBox(width: 8),
                        Expanded(child: _diagCell('存储 P95', '${((db['p95_ms'] as num?) ?? 0).toStringAsFixed(1)}ms', softBg, muted)),
                        const SizedBox(width: 8),
                        Expanded(child: _diagCell('缓存命中', '${((cache['hit_rate_pct'] as num?) ?? 0).toStringAsFixed(0)}%', softBg, muted)),
                        const SizedBox(width: 8),
                        Expanded(child: _diagCell('实时连接', '${t['sse_subscribers'] ?? 0}', softBg, muted)),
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

  Widget _themePill(String label, ThemeMode mode, Color surfaceCol, Color inkCol, Color muted) {
    final active = widget.store.themeMode == mode;
    return GestureDetector(
      onTap: () {
        HapticFeedback.selectionClick();
        widget.store.setThemeMode(mode);
      },
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 11),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: active ? surfaceCol : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Text(
          label,
          maxLines: 1,
          softWrap: false,
          style: TextStyle(
            fontSize: 11.5,
            fontWeight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? inkCol : muted,
          ),
        ),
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
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        children: [
          Icon(
            granted ? Icons.check_circle_rounded : Icons.error_outline_rounded,
            size: 16,
            color: granted ? okCol : warnCol,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(title, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500)),
          ),
          if (granted)
            Text('已允许', style: TextStyle(color: okCol, fontSize: 11.5, fontWeight: FontWeight.w600))
          else
            GestureDetector(
              onTap: onTap,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: warnCol.withValues(alpha: 0.45)),
                ),
                child: Text('去允许', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: warnCol)),
              ),
            ),
        ],
      ),
    );
  }

  Widget _diagCell(String label, String val, Color bg, Color muted) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(7)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 10, color: muted), maxLines: 1, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 2),
          Text(val, style: tabularText.copyWith(fontSize: 12, fontWeight: FontWeight.w600), maxLines: 1, overflow: TextOverflow.ellipsis),
        ],
      ),
    );
  }
}

class _ServerNodeSwitcherSheet extends StatefulWidget {
  final AppStore store;

  const _ServerNodeSwitcherSheet({required this.store});

  @override
  State<_ServerNodeSwitcherSheet> createState() => _ServerNodeSwitcherSheetState();
}

class _ServerNodeSwitcherSheetState extends State<_ServerNodeSwitcherSheet> {
  final Map<String, int?> _latencies = {};
  final Set<String> _pinging = {};
  bool _switching = false;

  @override
  void initState() {
    super.initState();
    _pingAll();
  }

  Future<void> _pingAll() async {
    for (final p in widget.store.profiles) {
      setState(() => _pinging.add(p.url));
      WxReadApiClient.pingServerMs(p.url).then((ms) {
        if (mounted) {
          setState(() {
            _pinging.remove(p.url);
            _latencies[p.url] = ms;
          });
        }
      });
    }
  }

  Future<void> _switchTo(ServerProfile p) async {
    final pwdCtrl = TextEditingController(text: widget.store.savedPassword);
    final pwd = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('切换到 ${p.name}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        content: TextField(
          controller: pwdCtrl,
          obscureText: true,
          autofocus: pwdCtrl.text.isEmpty,
          decoration: const InputDecoration(hintText: '输入该节点管理密码'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(pwdCtrl.text.trim()), child: const Text('连接')),
        ],
      ),
    );
    if (pwd == null || pwd.isEmpty || !mounted) return;
    setState(() => _switching = true);
    try {
      await widget.store.login(p.url, pwd, profileName: p.name, remember: widget.store.rememberPassword);
      if (mounted) {
        Navigator.of(context).pop();
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已切换到节点 ${p.name}')));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('切换失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _switching = false);
    }
  }

  Future<void> _addNode() async {
    final nameCtrl = TextEditingController();
    final urlCtrl = TextEditingController(text: 'http://');
    final pwdCtrl = TextEditingController(text: widget.store.savedPassword);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('添加服务器节点', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: nameCtrl, decoration: const InputDecoration(isDense: true, hintText: '节点名称（如 家庭 NAS）')),
            const SizedBox(height: 8),
            TextField(controller: urlCtrl, decoration: const InputDecoration(isDense: true, hintText: 'http://ip:port')),
            const SizedBox(height: 8),
            TextField(controller: pwdCtrl, obscureText: true, decoration: const InputDecoration(isDense: true, hintText: '管理密码')),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('保存并连接')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final url = urlCtrl.text.trim();
    final pwd = pwdCtrl.text.trim();
    if (url.isEmpty || pwd.isEmpty) return;
    setState(() => _switching = true);
    try {
      await widget.store.login(
        url,
        pwd,
        profileName: nameCtrl.text.trim().isNotEmpty ? nameCtrl.text.trim() : '自定义节点',
        remember: widget.store.rememberPassword,
      );
      if (mounted) {
        Navigator.of(context).pop();
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('新节点已保存并切换')));
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('连接失败：$e')));
    } finally {
      if (mounted) setState(() => _switching = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;
    final curUrl = widget.store.api.cleanBase;

    return Padding(
      padding: EdgeInsets.only(left: 16, right: 16, top: 10, bottom: MediaQuery.of(context).viewInsets.bottom + 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 36,
              height: 4,
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(color: borderCol, borderRadius: BorderRadius.circular(999)),
            ),
          ),
          Row(
            children: [
              const Expanded(child: Text('多服务器节点切换', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700))),
              TextButton.icon(
                style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                onPressed: _switching ? null : _pingAll,
                icon: const Icon(Icons.speed_rounded, size: 16),
                label: const Text('测速', style: TextStyle(fontSize: 12)),
              ),
              TextButton.icon(
                style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                onPressed: _switching ? null : _addNode,
                icon: const Icon(Icons.add_rounded, size: 16),
                label: const Text('新增', style: TextStyle(fontSize: 12)),
              ),
            ],
          ),
          const SizedBox(height: 6),
          ...widget.store.profiles.map((p) {
            final isCur = p.url == curUrl;
            final pinging = _pinging.contains(p.url);
            final ms = _latencies[p.url];
            final latText = pinging ? '测速中...' : (ms != null ? '${ms}ms' : '离线');
            final latCol = pinging ? muted : (ms != null ? okCol : dangerCol);
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: isCur ? primaryCol : borderCol),
              ),
              child: ListTile(
                dense: true,
                title: Row(
                  children: [
                    Expanded(
                      child: Text(p.name, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                    Text(latText, style: tabularText.copyWith(fontSize: 11, fontWeight: FontWeight.w600, color: latCol)),
                  ],
                ),
                subtitle: Text(p.url, style: tabularText.copyWith(fontSize: 11.5, color: muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: isCur
                    ? Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: primaryCol.withValues(alpha: 0.12),
                        ),
                        child: Text('当前', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: primaryCol)),
                      )
                    : Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          TextButton(
                            onPressed: _switching ? null : () => _switchTo(p),
                            child: const Text('切换', style: TextStyle(fontSize: 12)),
                          ),
                          if (widget.store.profiles.length > 1)
                            IconButton(
                              visualDensity: VisualDensity.compact,
                              icon: Icon(Icons.delete_outline_rounded, size: 17, color: dangerCol),
                              onPressed: _switching
                                  ? null
                                  : () async {
                                      await widget.store.removeProfile(p.url);
                                      if (mounted) setState(() {});
                                    },
                            ),
                        ],
                      ),
              ),
            );
          }),
        ],
      ),
    );
  }
}
