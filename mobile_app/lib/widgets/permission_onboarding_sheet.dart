import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/native_guard.dart';
import '../core/theme.dart';
import '../state/app_store.dart';

class PermissionOnboardingSheet extends StatefulWidget {
  final AppStore store;

  const PermissionOnboardingSheet({super.key, required this.store});

  @override
  State<PermissionOnboardingSheet> createState() => _PermissionOnboardingSheetState();
}

class _PermissionOnboardingSheetState extends State<PermissionOnboardingSheet>
    with WidgetsBindingObserver {
  bool _runningFlow = false;
  bool _awaitingBatteryReturn = false;
  bool _awaitingUsageReturn = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.store.refreshPermissions();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _handleAppResumed();
    }
  }

  Future<void> _handleAppResumed() async {
    await widget.store.refreshPermissions();
    if (!mounted) return;
    final p = widget.store.permStatus;
    if (_awaitingBatteryReturn) {
      _awaitingBatteryReturn = false;
      if (!p.usageAccess) {
        _awaitingUsageReturn = true;
        await NativeGuardBridge.openUsageSettings();
        return;
      }
    }
    if (_awaitingUsageReturn) {
      _awaitingUsageReturn = false;
    }
    if (p.usageAccess && !p.guardRunning) {
      await widget.store.toggleNativeGuard(true);
    }
    if (mounted) {
      setState(() => _runningFlow = false);
      if (widget.store.permStatus.allGranted) {
        await widget.store.dismissPermissionOnboarding();
        if (mounted) {
          HapticFeedback.mediumImpact();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('全部后台权限已就绪，手机阅读自动检测已开启')),
          );
          Navigator.of(context).pop(true);
        }
      }
    }
  }

  Future<void> _startSequentialFlow() async {
    HapticFeedback.lightImpact();
    setState(() => _runningFlow = true);
    await widget.store.refreshPermissions();
    var p = widget.store.permStatus;

    // Step 1: Notification runtime dialog (Android 13+)
    if (!p.notification) {
      await NativeGuardBridge.requestNotificationPermission();
      await widget.store.refreshPermissions();
      p = widget.store.permStatus;
    }

    // Step 2: Battery optimization whitelist popup
    if (!p.batteryIgnored) {
      _awaitingBatteryReturn = true;
      final alreadyOk = await NativeGuardBridge.requestIgnoreBatteryOptimizations();
      if (!alreadyOk) {
        return; // Wait for didChangeAppLifecycleState(resumed)
      }
      _awaitingBatteryReturn = false;
      await widget.store.refreshPermissions();
      p = widget.store.permStatus;
    }

    // Step 3: Usage Access settings (direct to package toggle on Android 10+)
    if (!p.usageAccess) {
      _awaitingUsageReturn = true;
      await NativeGuardBridge.openUsageSettings();
      return; // Wait for didChangeAppLifecycleState(resumed)
    }

    // All granted -> start background guard automatically
    await widget.store.toggleNativeGuard(true);
    await widget.store.dismissPermissionOnboarding();
    if (mounted) {
      setState(() => _runningFlow = false);
      Navigator.of(context).pop(true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.store,
      builder: (context, _) {
        final p = widget.store.permStatus;
        final cs = Theme.of(context).colorScheme;
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 22),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 36,
                    height: 4,
                    margin: const EdgeInsets.only(bottom: 16),
                    decoration: BoxDecoration(
                      color: Colors.grey.withValues(alpha: 0.35),
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ),
                Row(
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: cs.primary.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(Icons.verified_user_rounded, color: cs.primary),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('开启后台零冲突保护', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                          Text('已就绪 ${p.grantedCount}/3 项 · 点下方按钮依次点允许即可', style: const TextStyle(fontSize: 12, color: Colors.grey)),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                ClipRRect(
                  borderRadius: BorderRadius.circular(999),
                  child: LinearProgressIndicator(value: p.grantedCount / 3.0, minHeight: 5),
                ),
                const SizedBox(height: 14),
                _stepRow(
                  done: p.notification,
                  title: '1. 允许状态栏提醒',
                  desc: '保持后台守护运行并提示挂机自动暂停状态',
                  onTap: () async {
                    await NativeGuardBridge.requestNotificationPermission();
                    await widget.store.refreshPermissions();
                  },
                ),
                _stepRow(
                  done: p.batteryIgnored,
                  title: '2. 允许后台无限制运行',
                  desc: '加入电池优化白名单，防止系统锁屏后清理后台',
                  onTap: () async {
                    await NativeGuardBridge.requestIgnoreBatteryOptimizations();
                  },
                ),
                _stepRow(
                  done: p.usageAccess,
                  title: '3. 允许识别微信读书前台',
                  desc: '当你打开微信读书看书时，2 秒内自动暂停云端挂机',
                  onTap: () async {
                    _awaitingUsageReturn = true;
                    await NativeGuardBridge.openUsageSettings();
                  },
                ),
                const SizedBox(height: 16),
                FilledButton(
                  style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
                  onPressed: _runningFlow ? null : _startSequentialFlow,
                  child: Text(
                    p.allGranted
                        ? '全部已授权 · 立即启用守护'
                        : (_runningFlow ? '等待系统授权中...' : '一键自动开启（依次点允许）'),
                  ),
                ),
                const SizedBox(height: 6),
                TextButton(
                  onPressed: () async {
                    await widget.store.dismissPermissionOnboarding();
                    if (context.mounted) Navigator.of(context).pop(false);
                  },
                  child: const Text('暂不开启，稍后在「我的」里设置'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _stepRow({
    required bool done,
    required String title,
    required String desc,
    required VoidCallback onTap,
  }) {
    return ListTile(
      dense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 2, vertical: 2),
      leading: AnimatedSwitcher(
        duration: const Duration(milliseconds: 220),
        child: Icon(
          done ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
          key: ValueKey(done),
          color: done ? AppColors.lightOk : Colors.grey,
        ),
      ),
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
      subtitle: Text(desc, style: const TextStyle(fontSize: 11.5, color: Colors.grey)),
      trailing: done
          ? const Text('已允许', style: TextStyle(color: AppColors.lightOk, fontSize: 12, fontWeight: FontWeight.w600))
          : TextButton(onPressed: onTap, child: const Text('去允许')),
    );
  }
}
