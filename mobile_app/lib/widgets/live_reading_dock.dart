import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import 'motion.dart';

/// Persistent floating live reading capsule docked directly above the bottom NavigationBar.
/// Uses ValueListenableBuilder on store.clockTick so 1s ticks repaint ONLY this dock leaf.
class LiveReadingDock extends StatelessWidget {
  final AppStore store;
  final VoidCallback onJumpDashboard;
  final VoidCallback onOpenPauseSheet;

  const LiveReadingDock({
    super.key,
    required this.store,
    required this.onJumpDashboard,
    required this.onOpenPauseSheet,
  });

  @override
  Widget build(BuildContext context) {
    final running = store.dashboard?.runningTasks ?? const [];
    if (running.isEmpty) return const SizedBox.shrink();

    final task = running.first;
    final isMuted = store.dashboard?.guard.muted == true;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final surfaceCol = isDark ? AppColors.darkSurface : AppColors.lightSurface;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
      child: Material(
        color: surfaceCol,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: borderCol, width: 1),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onJumpDashboard,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: ValueListenableBuilder<int>(
              valueListenable: store.clockTick,
              builder: (context, _, __) {
                final live = store.liveTaskSeconds(task);
                final targetSec = (task.targetMinutes * 60).clamp(60, 86400);
                final pct = (live / targetSec).clamp(0.0, 1.0);
                final isYield = task.status == 'yielding';
                return Row(
                  children: [
                    if (task.status == 'running')
                      BreathingDot(color: okCol, size: 8)
                    else
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: isYield ? warnCol : primaryCol,
                        ),
                      ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  task.bookTitle,
                                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                isYield ? '手读暂停中' : '${fmtSec(live)} / ${fmtDurationHours(task.targetMinutes)}',
                                style: tabularText.copyWith(
                                  fontSize: 11.5,
                                  color: isDark ? AppColors.darkMuted : AppColors.lightMuted,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 5),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(999),
                            child: LinearProgressIndicator(
                              value: pct,
                              minHeight: 3.5,
                              color: isYield ? warnCol : primaryCol,
                              backgroundColor: isDark ? AppColors.darkSoft : AppColors.lightSoft,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: isMuted ? '恢复挂机' : '暂停挂机',
                      icon: Icon(
                        isMuted ? Icons.play_arrow_rounded : Icons.pause_rounded,
                        size: 20,
                        color: isMuted ? primaryCol : (isDark ? AppColors.darkInk : AppColors.lightInk),
                      ),
                      onPressed: () {
                        HapticFeedback.lightImpact();
                        if (isMuted) {
                          store.resumeAutoReading().catchError((_) {});
                        } else {
                          onOpenPauseSheet();
                        }
                      },
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: '停止任务',
                      icon: Icon(Icons.stop_rounded, size: 20, color: dangerCol),
                      onPressed: () {
                        HapticFeedback.mediumImpact();
                        store.stopTaskOptimistic(task.id).catchError((_) {});
                      },
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}
