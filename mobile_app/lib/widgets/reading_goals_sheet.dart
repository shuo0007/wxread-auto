import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';

class ReadingGoalsSheet extends StatefulWidget {
  final AppStore store;

  const ReadingGoalsSheet({super.key, required this.store});

  @override
  State<ReadingGoalsSheet> createState() => _ReadingGoalsSheetState();
}

class _ReadingGoalsSheetState extends State<ReadingGoalsSheet> {
  late TextEditingController _goalHoursCtrl;
  late TextEditingController _apiKeyCtrl;
  late TextEditingController _pushTargetCtrl;
  late TextEditingController _newPwdCtrl;
  String _pushChannel = '';
  bool _saving = false;
  bool _fetchingKey = false;
  bool _testingPush = false;

  @override
  void initState() {
    super.initState();
    final cfg = widget.store.settingsMap;
    final goalMin = parseJsonInt(cfg['daily_goal_minutes'], fallback: widget.store.dashboard?.dailyGoalMinutes ?? 120);
    _goalHoursCtrl = TextEditingController(text: (goalMin / 60.0).toStringAsFixed(1));
    _apiKeyCtrl = TextEditingController(text: (cfg['weread_api_key'] ?? '').toString());
    _pushChannel = (cfg['push_channel'] ?? '').toString();
    _pushTargetCtrl = TextEditingController(text: (cfg['push_target'] ?? '').toString());
    _newPwdCtrl = TextEditingController();
  }

  @override
  void dispose() {
    _goalHoursCtrl.dispose();
    _apiKeyCtrl.dispose();
    _pushTargetCtrl.dispose();
    _newPwdCtrl.dispose();
    super.dispose();
  }

  Future<void> _autoKey() async {
    setState(() => _fetchingKey = true);
    try {
      final res = await widget.store.api.autoFetchApiKey();
      final k = (res['weread_api_key'] ?? '').toString();
      if (k.isNotEmpty && mounted) {
        setState(() => _apiKeyCtrl.text = k);
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已自动获取并保存 Skill API Key')));
      } else if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('未获取到 API Key，请先扫码登录')));
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('获取失败：$e')));
    } finally {
      if (mounted) setState(() => _fetchingKey = false);
    }
  }

  Future<void> _testPush() async {
    setState(() => _testingPush = true);
    try {
      final res = await widget.store.api.testPush();
      final sent = res['sent'] == true;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(sent ? '测试推送发送成功' : '未发送：${res['reason'] ?? res['status'] ?? '请先保存推送配置'}')),
        );
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('测试失败：$e')));
    } finally {
      if (mounted) setState(() => _testingPush = false);
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final h = double.tryParse(_goalHoursCtrl.text.trim()) ?? 2.0;
      final goalMin = (h * 60).round().clamp(30, 1440);
      await widget.store.api.updateSettings({
        'daily_goal_minutes': goalMin,
        'weread_api_key': _apiKeyCtrl.text.trim(),
        'push_channel': _pushChannel,
        'push_target': _pushTargetCtrl.text.trim(),
        if (_newPwdCtrl.text.trim().isNotEmpty) 'panel_password': _newPwdCtrl.text.trim(),
      });
      await Future.wait([
        widget.store.refreshTelemetryAndSettings(),
        widget.store.refreshDashboard().catchError((_) {}),
      ]);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('全局设置已保存')));
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('保存失败：$e')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;

    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 10,
        bottom: MediaQuery.of(context).viewInsets.bottom + 20,
      ),
      child: SingleChildScrollView(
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
            const Text('阅读目标、校准与通知', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            Text('每日阅读目标（小时）', style: TextStyle(fontSize: 12, color: muted)),
            const SizedBox(height: 5),
            TextField(
              controller: _goalHoursCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              style: tabularText.copyWith(fontSize: 13.5),
              decoration: const InputDecoration(isDense: true, suffixText: '小时'),
            ),
            const SizedBox(height: 12),
            Text('官方 Skill API Key（校准官方时长）', style: TextStyle(fontSize: 12, color: muted)),
            const SizedBox(height: 5),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _apiKeyCtrl,
                    style: tabularText.copyWith(fontSize: 12.5),
                    decoration: const InputDecoration(isDense: true, hintText: 'wrk-...'),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  height: 40,
                  child: OutlinedButton(
                    onPressed: _fetchingKey ? null : _autoKey,
                    child: Text(_fetchingKey ? '获取中' : '自动获取', style: const TextStyle(fontSize: 12)),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text('消息推送通道（异常与安全告警）', style: TextStyle(fontSize: 12, color: muted)),
            const SizedBox(height: 5),
            DropdownButtonFormField<String>(
              initialValue: const ['', 'bark', 'pushplus', 'serverchan', 'telegram', 'webhook'].contains(_pushChannel)
                  ? _pushChannel
                  : '',
              isDense: true,
              items: const [
                DropdownMenuItem(value: '', child: Text('关闭通知', style: TextStyle(fontSize: 13))),
                DropdownMenuItem(value: 'bark', child: Text('Bark', style: TextStyle(fontSize: 13))),
                DropdownMenuItem(value: 'pushplus', child: Text('PushPlus', style: TextStyle(fontSize: 13))),
                DropdownMenuItem(value: 'serverchan', child: Text('Server酱', style: TextStyle(fontSize: 13))),
                DropdownMenuItem(value: 'telegram', child: Text('Telegram (bot_token|chat_id)', style: TextStyle(fontSize: 13))),
                DropdownMenuItem(value: 'webhook', child: Text('自定义 Webhook', style: TextStyle(fontSize: 13))),
              ],
              onChanged: (v) => setState(() => _pushChannel = v ?? ''),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _pushTargetCtrl,
                    style: const TextStyle(fontSize: 12.5),
                    decoration: const InputDecoration(isDense: true, hintText: '推送 Token 或 Webhook 地址'),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  height: 40,
                  child: OutlinedButton(
                    onPressed: _testingPush ? null : _testPush,
                    child: Text(_testingPush ? '发送中' : '测试', style: const TextStyle(fontSize: 12)),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text('修改控制台管理密码（留空不修改）', style: TextStyle(fontSize: 12, color: muted)),
            const SizedBox(height: 5),
            TextField(
              controller: _newPwdCtrl,
              obscureText: true,
              style: const TextStyle(fontSize: 13),
              decoration: const InputDecoration(isDense: true, hintText: '输入新密码'),
            ),
            const SizedBox(height: 16),
            SizedBox(
              height: 40,
              child: FilledButton(
                onPressed: _saving
                    ? null
                    : () {
                        HapticFeedback.lightImpact();
                        _save();
                      },
                child: Text(_saving ? '保存中...' : '保存设置', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
