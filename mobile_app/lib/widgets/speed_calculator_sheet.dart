import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';

class SpeedCalculatorSheet extends StatefulWidget {
  final AppStore store;
  final String bookId;
  final String bookTitle;
  final int initialTotalWords;
  final double initialProgressPct;
  final TaskItem? existingTask;
  final bool runImmediately;

  const SpeedCalculatorSheet({
    super.key,
    required this.store,
    required this.bookId,
    required this.bookTitle,
    this.initialTotalWords = 0,
    this.initialProgressPct = 0,
    this.existingTask,
    this.runImmediately = true,
  });

  @override
  State<SpeedCalculatorSheet> createState() => _SpeedCalculatorSheetState();
}

class _SpeedCalculatorSheetState extends State<SpeedCalculatorSheet> {
  late int _totalWords;
  late int _readWords;
  late double _wph;
  late int _targetMinutes;
  late String _scheduleType;
  late String _syncMode;
  late String _onFinish;
  late bool _inSmartPlan;
  late TextEditingController _daysCtrl;
  bool _analyzing = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final t = widget.existingTask;
    _totalWords = t?.totalWords ?? widget.initialTotalWords;
    final pct = t?.progressPct ?? widget.initialProgressPct;
    _readWords = _totalWords > 0 ? (_totalWords * (pct.clamp(0, 100) / 100.0)).round() : 0;
    _wph = (t?.wordsPerHour ?? 4.0).clamp(0.3, 50.0);
    _targetMinutes = t?.targetMinutes ?? 45;
    _scheduleType = t?.scheduleType ?? (widget.runImmediately ? 'manual' : 'daily');
    _syncMode = t?.progressSyncMode ?? 'cloud_latest';
    _onFinish = t?.onFinishAction ?? 'mark_stop';
    _inSmartPlan = t?.inSmartPlan ?? false;
    _daysCtrl = TextEditingController(text: (t?.targetFinishDays ?? 0) > 0 ? '${t!.targetFinishDays}' : '');
  }

  @override
  void dispose() {
    _daysCtrl.dispose();
    super.dispose();
  }

  Future<void> _analyzeWords() async {
    setState(() => _analyzing = true);
    try {
      final r = await widget.store.api.analyzeBook(widget.bookId);
      setState(() {
        _totalWords = (r['total_words'] as num?)?.toInt() ?? _totalWords;
        _readWords = (r['read_words'] as num?)?.toInt() ?? _readWords;
      });
      await widget.store.refreshBooks();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('字数分析失败: $e')));
      }
    } finally {
      if (mounted) setState(() => _analyzing = false);
    }
  }

  Future<void> _submit() async {
    setState(() => _saving = true);
    try {
      final days = int.tryParse(_daysCtrl.text.trim()) ?? 0;
      final body = <String, dynamic>{
        'target_minutes': _targetMinutes,
        'schedule_type': _scheduleType,
        'cron_expr': '30 8 * * *',
        'words_per_hour': double.parse(_wph.toStringAsFixed(2)),
        'target_finish_days': days,
        'progress_sync_mode': _syncMode,
        'on_finish_action': _onFinish,
        'auto_mark_finish': true,
        'in_smart_plan': _inSmartPlan,
      };
      if (widget.existingTask != null) {
        await widget.store.api.updateTask(widget.existingTask!.id, body);
      } else {
        body['book_id'] = widget.bookId;
        body['book_title'] = widget.bookTitle;
        final created = await widget.store.api.createTask(body);
        if (widget.runImmediately && _scheduleType == 'manual') {
          await widget.store.api.startTask(created.id);
        }
      }
      await widget.store.refreshAll();
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('保存失败: $e')));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final est = estimateReadingPlanLocal(
      totalWords: _totalWords,
      readWords: _readWords,
      wordsPerHour: _wph,
      dailyMinutes: _targetMinutes,
    );
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(widget.bookTitle, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text(
                        _totalWords > 0
                            ? '全书 ${fmtWords(_totalWords)} · 预计 ${est.remainingHours}h / ${est.remainingDays}天'
                            : '点击右侧按钮自动获取全书字数与进度',
                        style: tabularText.copyWith(fontSize: 12, color: Colors.grey),
                      ),
                    ],
                  ),
                ),
                OutlinedButton(
                  onPressed: _analyzing ? null : _analyzeWords,
                  child: Text(_analyzing ? '分析中...' : '测字数'),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('阅读速度：${_wph.toStringAsFixed(1)} 万字/小时', style: tabularText.copyWith(fontWeight: FontWeight.w600)),
                Chip(
                  label: Text(est.riskLabel, style: const TextStyle(fontSize: 11)),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
            Slider(
              value: _wph.clamp(0.3, 50.0),
              min: 0.3,
              max: 50.0,
              divisions: 497,
              onChanged: (v) => setState(() {
                _wph = double.parse(v.toStringAsFixed(1));
                _daysCtrl.text = '';
              }),
            ),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _daysCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: '目标读完天数（选填反推速度）', hintText: '如 30'),
                    onChanged: (val) {
                      final d = int.tryParse(val.trim()) ?? 0;
                      if (d > 0 && _totalWords > 0) {
                        final rev = estimateReadingPlanLocal(
                          totalWords: _totalWords,
                          readWords: _readWords,
                          targetFinishDays: d,
                          dailyMinutes: _targetMinutes,
                        );
                        setState(() => _wph = rev.wordsPerHour);
                      }
                    },
                  ),
                ),
                const SizedBox(width: 10),
                DropdownButton<int>(
                  value: [15, 30, 45, 60, 90, 120, 180].contains(_targetMinutes) ? _targetMinutes : 45,
                  items: [15, 30, 45, 60, 90, 120, 180]
                      .map((m) => DropdownMenuItem(value: m, child: Text('$m 分钟')))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setState(() => _targetMinutes = v);
                  },
                ),
              ],
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'manual', label: Text('立即/手动')),
                ButtonSegment(value: 'daily', label: Text('每天定时')),
              ],
              selected: {_scheduleType == 'daily' ? 'daily' : 'manual'},
              onSelectionChanged: (s) => setState(() => _scheduleType = s.first),
            ),
            const SizedBox(height: 8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('纳入多书「智能配时」自动排程池', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              value: _inSmartPlan,
              onChanged: (v) => setState(() => _inSmartPlan = v),
            ),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _syncMode,
                    decoration: const InputDecoration(labelText: '进度对齐'),
                    items: const [
                      DropdownMenuItem(value: 'cloud_latest', child: Text('防回退取较新')),
                      DropdownMenuItem(value: 'force_cloud', child: Text('跟随云端')),
                      DropdownMenuItem(value: 'local_only', child: Text('仅按本地')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _syncMode = v);
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _onFinish,
                    decoration: const InputDecoration(labelText: '读完动作'),
                    items: const [
                      DropdownMenuItem(value: 'mark_stop', child: Text('标读完停刷')),
                      DropdownMenuItem(value: 'next_queue', child: Text('自动切下本')),
                      DropdownMenuItem(value: 'loop_restart', child: Text('循环重读')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _onFinish = v);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: cs.primary, padding: const EdgeInsets.symmetric(vertical: 14)),
              onPressed: _saving ? null : _submit,
              child: Text(_saving
                  ? '保存中...'
                  : (widget.existingTask != null ? '保存计划修改' : (_scheduleType == 'manual' && widget.runImmediately ? '保存并立即开刷' : '保存阅读计划'))),
            ),
          ],
        ),
      ),
    );
  }
}
