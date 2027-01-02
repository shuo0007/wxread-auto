import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import 'book_detail_sheet.dart';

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
  static const _hourPresets = [0.5, 1.0, 2.0, 3.0, 5.0];

  late int _totalWords;
  late int _readWords;
  late double _wph;
  late int _targetMinutes;
  late String _scheduleType;
  late String _syncMode;
  late String _onFinish;
  late bool _inSmartPlan;
  late bool _enabled;
  late TimeOfDay _dailyTime;
  late DateTime _onceDateTime;
  late TextEditingController _daysCtrl;
  late TextEditingController _hoursCtrl;
  bool _autoFetching = false;
  bool _saving = false;
  bool _showAdvanced = false;

  @override
  void initState() {
    super.initState();
    final t = widget.existingTask;
    _totalWords = t?.totalWords ?? widget.initialTotalWords;
    final pct = t?.progressPct ?? widget.initialProgressPct;
    _readWords = _totalWords > 0 ? (_totalWords * (pct.clamp(0, 100) / 100.0)).round() : 0;
    _wph = (t?.wordsPerHour ?? widget.store.lastWordsPerHour).clamp(0.3, 50.0);
    _targetMinutes = (t?.targetMinutes ?? widget.store.lastTargetMinutes).clamp(10, 720);
    _scheduleType = t?.scheduleType ?? (widget.runImmediately ? 'manual' : 'daily');
    _syncMode = t?.progressSyncMode ?? 'cloud_latest';
    _onFinish = t?.onFinishAction ?? 'mark_stop';
    _inSmartPlan = t?.inSmartPlan ?? false;
    _enabled = t?.enabled ?? true;
    _dailyTime = _parseCronTime(t?.cronExpr ?? '30 8 * * *');
    final parsedOnce = (t != null && t.runAt.isNotEmpty) ? DateTime.tryParse(t.runAt)?.toLocal() : null;
    final defaultOnce = DateTime.now().add(const Duration(hours: 1));
    _onceDateTime = (parsedOnce != null && parsedOnce.isAfter(DateTime.now())) ? parsedOnce : defaultOnce;
    _daysCtrl = TextEditingController(text: (t?.targetFinishDays ?? 0) > 0 ? '${t!.targetFinishDays}' : '');
    _hoursCtrl = TextEditingController(text: _formatHourInput(_targetMinutes));
    if (_totalWords <= 0) {
      _autoHydrateWords();
    }
  }

  String _formatHourInput(int mins) {
    final h = mins / 60.0;
    if ((h - h.roundToDouble()).abs() < 0.01) return '${h.round()}';
    return h.toStringAsFixed(1);
  }

  TimeOfDay _parseCronTime(String cron) {
    final parts = cron.trim().split(RegExp(r'\s+'));
    if (parts.length >= 2) {
      final m = int.tryParse(parts[0]) ?? 30;
      final h = int.tryParse(parts[1]) ?? 8;
      return TimeOfDay(hour: h.clamp(0, 23), minute: m.clamp(0, 59));
    }
    return const TimeOfDay(hour: 8, minute: 30);
  }

  String _fmtTod(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  String _fmtDateTime(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  Future<void> _pickDailyTime() async {
    final picked = await showTimePicker(context: context, initialTime: _dailyTime);
    if (picked != null && mounted) {
      HapticFeedback.selectionClick();
      setState(() => _dailyTime = picked);
    }
  }

  Future<void> _pickOnceDateTime() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: _onceDateTime.isAfter(now) ? _onceDateTime : now,
      firstDate: now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return;
    final tod = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_onceDateTime),
    );
    if (tod == null || !mounted) return;
    HapticFeedback.selectionClick();
    setState(() {
      _onceDateTime = DateTime(date.year, date.month, date.day, tod.hour, tod.minute);
    });
  }

  Future<void> _autoHydrateWords() async {
    setState(() => _autoFetching = true);
    try {
      final r = await widget.store.api.analyzeBook(widget.bookId);
      if (!mounted) return;
      setState(() {
        _totalWords = (r['total_words'] as num?)?.toInt() ?? _totalWords;
        _readWords = (r['read_words'] as num?)?.toInt() ?? _readWords;
      });
      await widget.store.refreshBooks();
    } catch (_) {
    } finally {
      if (mounted) setState(() => _autoFetching = false);
    }
  }

  @override
  void dispose() {
    _daysCtrl.dispose();
    _hoursCtrl.dispose();
    super.dispose();
  }

  void _selectHours(double h) {
    HapticFeedback.selectionClick();
    final mins = (h * 60).round().clamp(10, 720);
    setState(() {
      _targetMinutes = mins;
      _hoursCtrl.text = _formatHourInput(mins);
    });
  }

  Future<void> _submit() async {
    setState(() => _saving = true);
    try {
      final days = int.tryParse(_daysCtrl.text.trim()) ?? 0;
      final cronStr = '${_dailyTime.minute} ${_dailyTime.hour} * * *';
      final runAtIso = _scheduleType == 'once'
          ? '${_onceDateTime.year}-${_onceDateTime.month.toString().padLeft(2, '0')}-${_onceDateTime.day.toString().padLeft(2, '0')}T${_onceDateTime.hour.toString().padLeft(2, '0')}:${_onceDateTime.minute.toString().padLeft(2, '0')}:00+08:00'
          : '';
      final body = <String, dynamic>{
        'target_minutes': _targetMinutes.clamp(10, 720),
        'schedule_type': _scheduleType,
        'cron_expr': cronStr,
        if (_scheduleType == 'once') 'run_at': runAtIso,
        'words_per_hour': double.parse(_wph.toStringAsFixed(2)),
        'target_finish_days': days,
        'progress_sync_mode': _syncMode,
        'on_finish_action': _onFinish,
        'auto_mark_finish': true,
        'in_smart_plan': _inSmartPlan,
        'enabled': _enabled,
      };
      await widget.store.rememberBookConfig(_targetMinutes, _wph);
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
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('保存失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;

    final est = estimateReadingPlanLocal(
      totalWords: _totalWords,
      readWords: _readWords,
      wordsPerHour: _wph,
      dailyMinutes: _targetMinutes,
    );
    final riskColor = est.riskLevel == 'realistic' ? okCol : (est.riskLevel == 'fast' ? primaryCol : warnCol);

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
            // Header (zero manual word-count button — automatically hydrated!)
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(widget.bookTitle, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis),
                      const SizedBox(height: 2),
                      Text(
                        _autoFetching
                            ? '正在自动获取全书字数与进度...'
                            : (_totalWords > 0
                                ? '全书 ${fmtWords(_totalWords)} · 预计 ${est.remainingHours.toStringAsFixed(1)}h (${est.remainingDays}天)'
                                : '自动获取字数中'),
                        style: tabularText.copyWith(fontSize: 12, color: muted),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: riskColor.withValues(alpha: 0.12),
                  ),
                  child: Text(est.riskLabel, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: riskColor)),
                ),
              ],
            ),
            const SizedBox(height: 14),

            // Speed Slider
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('阅读速度', style: TextStyle(fontSize: 12.5, color: muted)),
                Text('${_wph.toStringAsFixed(1)} 万字/小时', style: tabularText.copyWith(fontSize: 13.5, fontWeight: FontWeight.w600)),
              ],
            ),
            SliderTheme(
              data: SliderTheme.of(context).copyWith(
                trackHeight: 3,
                thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 7),
                overlayShape: const RoundSliderOverlayShape(overlayRadius: 16),
              ),
              child: Slider(
                value: _wph.clamp(0.3, 50.0),
                min: 0.3,
                max: 50.0,
                divisions: 497,
                onChanged: (v) => setState(() {
                  _wph = double.parse(v.toStringAsFixed(1));
                  _daysCtrl.text = '';
                }),
              ),
            ),

            // Session Duration (Hours)
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('单次刷读时长（小时）', style: TextStyle(fontSize: 12.5, color: muted)),
                Text(fmtDurationHours(_targetMinutes), style: tabularText.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600, color: primaryCol)),
              ],
            ),
            const SizedBox(height: 7),
            Row(
              children: [
                ..._hourPresets.map((h) {
                  final sel = (_targetMinutes - (h * 60).round()).abs() <= 1;
                  final lbl = h == h.roundToDouble() ? '${h.round()}h' : '${h}h';
                  return Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: _pill(
                        label: lbl,
                        selected: sel,
                        primaryCol: primaryCol,
                        softBg: softBg,
                        muted: muted,
                        onTap: () => _selectHours(h),
                      ),
                    ),
                  );
                }),
                SizedBox(
                  width: 64,
                  height: 32,
                  child: TextField(
                    controller: _hoursCtrl,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    textAlign: TextAlign.center,
                    style: tabularText.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600),
                    decoration: const InputDecoration(
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                      suffixText: 'h',
                    ),
                    onChanged: (v) {
                      final h = double.tryParse(v.trim());
                      if (h != null && h >= 0.1 && h <= 12.0) {
                        setState(() => _targetMinutes = (h * 60).round().clamp(10, 720));
                      }
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),

            // 3-mode Schedule Switcher (立即开刷 / 每天定时 / 单次定时)
            Container(
              height: 34,
              padding: const EdgeInsets.all(3),
              decoration: BoxDecoration(color: softBg, borderRadius: BorderRadius.circular(8)),
              child: Row(
                children: [
                  _segTab('立即开刷', _scheduleType == 'manual', isDark, () => setState(() => _scheduleType = 'manual')),
                  _segTab('每天定时', _scheduleType == 'daily', isDark, () => setState(() => _scheduleType = 'daily')),
                  _segTab('单次定时', _scheduleType == 'once', isDark, () => setState(() => _scheduleType = 'once')),
                ],
              ),
            ),
            const SizedBox(height: 8),

            // Time Picker Row + Target Days
            Row(
              children: [
                if (_scheduleType == 'daily') ...[
                  Expanded(
                    flex: 6,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(8),
                      onTap: _pickDailyTime,
                      child: Container(
                        height: 36,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: borderCol),
                          color: softBg,
                        ),
                        child: Row(
                          children: [
                            Icon(Icons.access_time_rounded, size: 15, color: primaryCol),
                            const SizedBox(width: 6),
                            Text('每日 ${_fmtTod(_dailyTime)}', style: tabularText.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600)),
                            const Spacer(),
                            Text('修改', style: TextStyle(fontSize: 11.5, color: primaryCol)),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                ] else if (_scheduleType == 'once') ...[
                  Expanded(
                    flex: 6,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(8),
                      onTap: _pickOnceDateTime,
                      child: Container(
                        height: 36,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: borderCol),
                          color: softBg,
                        ),
                        child: Row(
                          children: [
                            Icon(Icons.event_rounded, size: 15, color: primaryCol),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                _fmtDateTime(_onceDateTime),
                                style: tabularText.copyWith(fontSize: 11.5, fontWeight: FontWeight.w600),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  flex: 4,
                  child: SizedBox(
                    height: 36,
                    child: TextField(
                      controller: _daysCtrl,
                      keyboardType: TextInputType.number,
                      style: tabularText.copyWith(fontSize: 12.5),
                      decoration: const InputDecoration(
                        isDense: true,
                        hintText: '目标读完天数',
                        contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      ),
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
                ),
              ],
            ),
            if (widget.existingTask != null) ...[
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: _compactToggleChip(
                      label: '加入自动排程',
                      value: _inSmartPlan,
                      primaryCol: primaryCol,
                      softBg: softBg,
                      muted: muted,
                      onTap: () => setState(() => _inSmartPlan = !_inSmartPlan),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _compactToggleChip(
                      label: '启用定时计划',
                      value: _enabled,
                      primaryCol: okCol,
                      softBg: softBg,
                      muted: muted,
                      onTap: () => setState(() => _enabled = !_enabled),
                    ),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 8),

            // Collapsible Advanced Options (keeps main sheet ultra-clean)
            InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: () => setState(() => _showAdvanced = !_showAdvanced),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('高级选项（进度对齐 / 读完动作 / 排程池）', style: TextStyle(fontSize: 12, color: muted)),
                    Icon(_showAdvanced ? Icons.expand_less : Icons.expand_more, size: 18, color: muted),
                  ],
                ),
              ),
            ),
            if (_showAdvanced) ...[
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _syncMode,
                      isDense: true,
                      decoration: const InputDecoration(labelText: '进度对齐', isDense: true),
                      items: const [
                        DropdownMenuItem(value: 'cloud_latest', child: Text('防回退取较新', style: TextStyle(fontSize: 12.5))),
                        DropdownMenuItem(value: 'force_cloud', child: Text('跟随云端', style: TextStyle(fontSize: 12.5))),
                        DropdownMenuItem(value: 'local_only', child: Text('仅按本地', style: TextStyle(fontSize: 12.5))),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _syncMode = v);
                      },
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _onFinish,
                      isDense: true,
                      decoration: const InputDecoration(labelText: '读完动作', isDense: true),
                      items: const [
                        DropdownMenuItem(value: 'mark_stop', child: Text('标读完停刷', style: TextStyle(fontSize: 12.5))),
                        DropdownMenuItem(value: 'next_queue', child: Text('自动切下本', style: TextStyle(fontSize: 12.5))),
                        DropdownMenuItem(value: 'loop_restart', child: Text('循环重读', style: TextStyle(fontSize: 12.5))),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _onFinish = v);
                      },
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('同时加入自动排程池', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500)),
                  Transform.scale(
                    scale: 0.84,
                    child: Switch(value: _inSmartPlan, onChanged: (v) => setState(() => _inSmartPlan = v)),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 12),

            // Slim 40px Submit Button
            SizedBox(
              height: 40,
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: primaryCol, padding: EdgeInsets.zero),
                onPressed: _saving ? null : _submit,
                child: Text(
                  _saving
                      ? '保存中...'
                      : (widget.existingTask != null
                          ? '保存计划修改'
                          : (_scheduleType == 'manual' && widget.runImmediately ? '保存并立即开刷' : '保存阅读计划')),
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                ),
              ),
            ),

            if (widget.existingTask != null) ...[
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  TextButton.icon(
                    style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                    icon: Icon(Icons.history_rounded, size: 15, color: muted),
                    label: Text('查看刷读记录', style: TextStyle(fontSize: 12, color: muted)),
                    onPressed: () {
                      Navigator.of(context).pop();
                      showModalBottomSheet(
                        context: context,
                        isScrollControlled: true,
                        useSafeArea: true,
                        builder: (_) => BookDetailSheet(
                          store: widget.store,
                          bookId: widget.bookId,
                          initialTitle: widget.bookTitle,
                        ),
                      );
                    },
                  ),
                  TextButton.icon(
                    style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                    icon: Icon(
                      Icons.delete_outline_rounded,
                      size: 15,
                      color: isDark ? AppColors.darkDanger : AppColors.lightDanger,
                    ),
                    label: Text(
                      '删除计划',
                      style: TextStyle(fontSize: 12, color: isDark ? AppColors.darkDanger : AppColors.lightDanger),
                    ),
                    onPressed: _saving
                        ? null
                        : () async {
                            final ok = await showDialog<bool>(
                              context: context,
                              builder: (ctx) => AlertDialog(
                                title: const Text('删除阅读计划', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                content: Text('确定删除《${widget.bookTitle}》的刷读计划吗？已刷进度与历史记录不受影响。', style: const TextStyle(fontSize: 13)),
                                actions: [
                                  TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('取消')),
                                  FilledButton(
                                    style: FilledButton.styleFrom(backgroundColor: isDark ? AppColors.darkDanger : AppColors.lightDanger),
                                    onPressed: () => Navigator.of(ctx).pop(true),
                                    child: const Text('删除'),
                                  ),
                                ],
                              ),
                            );
                            if (ok == true) {
                              await widget.store.api.deleteTask(widget.existingTask!.id);
                              await widget.store.refreshAll();
                              if (context.mounted) Navigator.of(context).pop(true);
                            }
                          },
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _pill({
    required String label,
    required bool selected,
    required Color primaryCol,
    required Color softBg,
    required Color muted,
    required VoidCallback onTap,
  }) {
    return SizedBox(
      height: 32,
      child: Material(
        color: selected ? primaryCol : softBg,
        borderRadius: BorderRadius.circular(7),
        child: InkWell(
          borderRadius: BorderRadius.circular(7),
          onTap: onTap,
          child: Center(
            child: Text(
              label,
              style: tabularText.copyWith(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: selected ? Colors.white : muted,
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _compactToggleChip({
    required String label,
    required bool value,
    required Color primaryCol,
    required Color softBg,
    required Color muted,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: () {
        HapticFeedback.selectionClick();
        onTap();
      },
      child: Container(
        height: 32,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(8),
          color: value ? primaryCol.withValues(alpha: 0.11) : softBg,
          border: Border.all(color: value ? primaryCol.withValues(alpha: 0.45) : Colors.transparent),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(value ? Icons.check_circle_rounded : Icons.radio_button_unchecked, size: 14, color: value ? primaryCol : muted),
            const SizedBox(width: 5),
            Text(
              label,
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: value ? primaryCol : muted),
            ),
          ],
        ),
      ),
    );
  }

  Widget _segTab(String label, bool active, bool isDark, VoidCallback onTap) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? (isDark ? AppColors.darkSurface : AppColors.lightSurface) : Colors.transparent,
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              color: active
                  ? (isDark ? AppColors.darkInk : AppColors.lightInk)
                  : (isDark ? AppColors.darkMuted : AppColors.lightMuted),
            ),
          ),
        ),
      ),
    );
  }
}
