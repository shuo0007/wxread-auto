import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';

class DndEditorSheet extends StatefulWidget {
  final AppStore store;

  const DndEditorSheet({super.key, required this.store});

  @override
  State<DndEditorSheet> createState() => _DndEditorSheetState();
}

class _DndEditorSheetState extends State<DndEditorSheet> {
  late bool _guardEnabled;
  late bool _autoResume;
  late int _cooldownMinutes;
  late List<TimeSlot> _slots;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final g = widget.store.smartPlan?.guard ?? widget.store.dashboard?.guard ?? const GuardState();
    _guardEnabled = g.guardEnabled;
    _autoResume = g.autoResume;
    _cooldownMinutes = g.cooldownMinutes.clamp(2, 60);
    _slots = List<TimeSlot>.from(g.dndSlots);
  }

  TimeOfDay _parseTod(String hhmm) {
    final p = hhmm.split(':');
    final h = int.tryParse(p.isNotEmpty ? p[0] : '20') ?? 20;
    final m = int.tryParse(p.length > 1 ? p[1] : '0') ?? 0;
    return TimeOfDay(hour: h.clamp(0, 23), minute: m.clamp(0, 59));
  }

  String _fmtTod(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  Future<void> _pickSlotTime(int idx, bool isStart) async {
    final cur = _slots[idx];
    final picked = await showTimePicker(
      context: context,
      initialTime: _parseTod(isStart ? cur.start : cur.end),
    );
    if (picked == null || !mounted) return;
    HapticFeedback.selectionClick();
    setState(() {
      _slots[idx] = TimeSlot(
        label: cur.label,
        start: isStart ? _fmtTod(picked) : cur.start,
        end: isStart ? cur.end : _fmtTod(picked),
        enabled: cur.enabled,
      );
    });
  }

  Future<void> _editSlotLabel(int idx) async {
    final ctrl = TextEditingController(text: _slots[idx].label);
    final res = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('免打扰名称', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        content: TextField(controller: ctrl, autofocus: true, decoration: const InputDecoration(hintText: '例如 晚间手读免打扰')),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()), child: const Text('确定')),
        ],
      ),
    );
    if (res != null && res.isNotEmpty && mounted) {
      final cur = _slots[idx];
      setState(() => _slots[idx] = TimeSlot(label: res, start: cur.start, end: cur.end, enabled: cur.enabled));
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await widget.store.api.updateGuard({
        'guard_enabled': _guardEnabled,
        'guard_auto_resume': _autoResume,
        'guard_cooldown_minutes': _cooldownMinutes,
        'guard_dnd_slots': _slots.map((e) => e.toJson()).toList(),
      });
      await Future.wait([
        widget.store.refreshDashboard().catchError((_) {}),
        widget.store.refreshTasksAndSmartPlan().catchError((_) {}),
      ]);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('免打扰与冷却设置已保存并重算排程')));
        Navigator.of(context).pop(true);
      }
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
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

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
            const Text('免打扰与手读冷却设置', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _switchBox('自动避让暂停', _guardEnabled, borderCol, (v) => setState(() => _guardEnabled = v)),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _switchBox('冷却自动恢复', _autoResume, borderCol, (v) => setState(() => _autoResume = v)),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('退出微信读书后冷却等待', style: TextStyle(fontSize: 12.5, color: muted)),
                Text('$_cooldownMinutes 分钟', style: tabularText.copyWith(fontSize: 13, fontWeight: FontWeight.w600, color: primaryCol)),
              ],
            ),
            SliderTheme(
              data: SliderTheme.of(context).copyWith(
                trackHeight: 3,
                thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 7),
              ),
              child: Slider(
                value: _cooldownMinutes.toDouble(),
                min: 2,
                max: 60,
                divisions: 58,
                onChanged: (v) => setState(() => _cooldownMinutes = v.round()),
              ),
            ),
            const SizedBox(height: 6),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('固定免打扰时段', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                TextButton.icon(
                  style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                  icon: const Icon(Icons.add_rounded, size: 16),
                  label: const Text('添加时段', style: TextStyle(fontSize: 12)),
                  onPressed: () {
                    HapticFeedback.selectionClick();
                    setState(() {
                      _slots.add(const TimeSlot(label: '晚间免打扰', start: '20:00', end: '22:30', enabled: true));
                    });
                  },
                ),
              ],
            ),
            if (_slots.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text('暂无固定免打扰时段（全天依赖实时手读检测）', style: TextStyle(fontSize: 12, color: muted)),
              )
            else
              ...List.generate(_slots.length, (i) {
                final sl = _slots[i];
                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: borderCol),
                    color: softBg,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            GestureDetector(
                              onTap: () => _editSlotLabel(i),
                              child: Text(
                                sl.label.isNotEmpty ? sl.label : '免打扰时段',
                                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                              ),
                            ),
                            const SizedBox(height: 5),
                            Row(
                              children: [
                                _timeChip(sl.start, primaryCol, () => _pickSlotTime(i, true)),
                                Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 6),
                                  child: Text('至', style: TextStyle(fontSize: 11.5, color: muted)),
                                ),
                                _timeChip(sl.end, primaryCol, () => _pickSlotTime(i, false)),
                              ],
                            ),
                          ],
                        ),
                      ),
                      Transform.scale(
                        scale: 0.78,
                        child: Switch(
                          value: sl.enabled,
                          onChanged: (v) => setState(() {
                            _slots[i] = TimeSlot(label: sl.label, start: sl.start, end: sl.end, enabled: v);
                          }),
                        ),
                      ),
                      IconButton(
                        visualDensity: VisualDensity.compact,
                        icon: Icon(Icons.delete_outline_rounded, size: 18, color: dangerCol),
                        onPressed: () => setState(() => _slots.removeAt(i)),
                      ),
                    ],
                  ),
                );
              }),
            const SizedBox(height: 12),
            SizedBox(
              height: 40,
              child: FilledButton(
                onPressed: _saving ? null : _save,
                child: Text(_saving ? '保存中...' : '保存设置', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _switchBox(String title, bool val, Color borderCol, ValueChanged<bool> onChanged) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(9), border: Border.all(color: borderCol)),
      child: Row(
        children: [
          Expanded(child: Text(title, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500))),
          Transform.scale(scale: 0.76, child: Switch(value: val, onChanged: onChanged)),
        ],
      ),
    );
  }

  Widget _timeChip(String text, Color primaryCol, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(6),
          color: primaryCol.withValues(alpha: 0.12),
        ),
        child: Text(text, style: tabularText.copyWith(fontSize: 12, fontWeight: FontWeight.w600, color: primaryCol)),
      ),
    );
  }
}
