import 'dart:math' as math;

class PermissionSnapshot {
  final bool notification;
  final bool batteryIgnored;
  final bool usageAccess;
  final bool accessibilityEnabled;
  final bool guardRunning;
  final bool autoStartEnabled;

  const PermissionSnapshot({
    this.notification = false,
    this.batteryIgnored = false,
    this.usageAccess = false,
    this.accessibilityEnabled = false,
    this.guardRunning = false,
    this.autoStartEnabled = true,
  });

  bool get allGranted => notification && batteryIgnored && usageAccess;

  int get grantedCount =>
      (notification ? 1 : 0) + (batteryIgnored ? 1 : 0) + (usageAccess ? 1 : 0);

  factory PermissionSnapshot.fromMap(Map<dynamic, dynamic>? m) {
    if (m == null) return const PermissionSnapshot();
    return PermissionSnapshot(
      notification: m['notification'] == true,
      batteryIgnored: m['batteryIgnored'] == true,
      usageAccess: m['usageAccess'] == true,
      accessibilityEnabled: m['accessibilityEnabled'] == true,
      guardRunning: m['guardRunning'] == true,
      autoStartEnabled: m['autoStartEnabled'] != false,
    );
  }
}

class ServerProfile {
  final String name;
  final String url;

  const ServerProfile({required this.name, required this.url});

  factory ServerProfile.fromJson(Map<String, dynamic> j) => ServerProfile(
        name: (j['name'] ?? '默认服务器').toString(),
        url: (j['url'] ?? '').toString(),
      );

  Map<String, dynamic> toJson() => {'name': name, 'url': url};
}

class GuardState {
  final bool guardEnabled;
  final int cooldownMinutes;
  final bool autoResume;
  final bool countManualTowardGoal;
  final bool muted;
  final String muteUntil;
  final String muteSource;
  final bool inDnd;
  final String dndLabel;
  final bool phoneActive;
  final int cooldownRemainingSeconds;
  final String lastPhoneBook;
  final List<TimeSlot> dndSlots;

  const GuardState({
    this.guardEnabled = true,
    this.cooldownMinutes = 10,
    this.autoResume = true,
    this.countManualTowardGoal = true,
    this.muted = false,
    this.muteUntil = '',
    this.muteSource = '',
    this.inDnd = false,
    this.dndLabel = '',
    this.phoneActive = false,
    this.cooldownRemainingSeconds = 0,
    this.lastPhoneBook = '',
    this.dndSlots = const [],
  });

  bool get isYielding => muted || phoneActive || inDnd;

  factory GuardState.fromJson(Map<String, dynamic> j) {
    final rawSlots = (j['guard_dnd_slots'] as List<dynamic>? ?? []);
    return GuardState(
      guardEnabled: j['guard_enabled'] != false,
      cooldownMinutes: (j['guard_cooldown_minutes'] as num?)?.toInt() ?? 10,
      autoResume: j['guard_auto_resume'] != false,
      countManualTowardGoal: j['count_manual_reading_toward_goal'] != false,
      muted: j['muted'] == true,
      muteUntil: (j['mute_until'] ?? '').toString(),
      muteSource: (j['mute_source'] ?? '').toString(),
      inDnd: j['in_dnd'] == true,
      dndLabel: (j['dnd_label'] ?? '').toString(),
      phoneActive: j['phone_active'] == true,
      cooldownRemainingSeconds: (j['cooldown_remaining_seconds'] as num?)?.toInt() ?? 0,
      lastPhoneBook: (j['last_phone_book'] ?? '').toString(),
      dndSlots: rawSlots.whereType<Map<String, dynamic>>().map(TimeSlot.fromJson).toList(),
    );
  }
}

class TimeSlot {
  final String label;
  final String start;
  final String end;
  final bool enabled;

  const TimeSlot({
    required this.label,
    required this.start,
    required this.end,
    this.enabled = true,
  });

  factory TimeSlot.fromJson(Map<String, dynamic> j) => TimeSlot(
        label: (j['label'] ?? '').toString(),
        start: (j['start'] ?? '00:00').toString(),
        end: (j['end'] ?? '00:00').toString(),
        enabled: j['enabled'] != false,
      );

  Map<String, dynamic> toJson() => {
        'label': label,
        'start': start,
        'end': end,
        'enabled': enabled,
      };
}

class BookItem {
  final String bookId;
  final String title;
  final String author;
  final String coverUrl;
  final double progressPct;
  final int totalWords;
  final int chapterCount;
  final int currentChapterIdx;
  final int readingTime;
  final List<String> archives;
  final bool isFinished;

  const BookItem({
    required this.bookId,
    required this.title,
    this.author = '',
    this.coverUrl = '',
    this.progressPct = 0,
    this.totalWords = 0,
    this.chapterCount = 0,
    this.currentChapterIdx = 0,
    this.readingTime = 0,
    this.archives = const [],
    this.isFinished = false,
  });

  factory BookItem.fromJson(Map<String, dynamic> j) {
    final pct = (j['progress_pct'] as num?)?.toDouble() ?? (j['progress'] as num?)?.toDouble() ?? 0.0;
    return BookItem(
      bookId: (j['book_id'] ?? '').toString(),
      title: (j['title'] ?? '').toString(),
      author: (j['author'] ?? '').toString(),
      coverUrl: (j['cover_url'] ?? '').toString(),
      progressPct: pct,
      totalWords: (j['total_words'] as num?)?.toInt() ?? 0,
      chapterCount: (j['chapter_count'] as num?)?.toInt() ?? 0,
      currentChapterIdx: (j['current_chapter_idx'] as num?)?.toInt() ?? 0,
      readingTime: (j['reading_time'] as num?)?.toInt() ?? 0,
      archives: (j['archives'] as List<dynamic>? ?? []).map((e) => e.toString()).toList(),
      isFinished: (j['is_finished'] as num?)?.toInt() == 1 || j['is_finished'] == true,
    );
  }
}

class TaskItem {
  final int id;
  final String bookId;
  final String bookTitle;
  final int targetMinutes;
  final String scheduleType;
  final String cronExpr;
  final String runAt;
  final int jitterMinutes;
  final int currentChapterIdx;
  final int elapsedSeconds;
  final bool enabled;
  final String status;
  final String statusLabel;
  final String lastRunAt;
  final String lastError;
  final double wordsPerHour;
  final int targetFinishDays;
  final String progressSyncMode;
  final String onFinishAction;
  final bool inSmartPlan;
  final int weight;
  final int priority;
  final double progressPct;
  final int totalWords;
  final int remainingWords;
  final double etaHours;
  final int etaDays;
  final String etaDate;

  const TaskItem({
    required this.id,
    required this.bookId,
    required this.bookTitle,
    this.targetMinutes = 30,
    this.scheduleType = 'daily',
    this.cronExpr = '0 8 * * *',
    this.runAt = '',
    this.jitterMinutes = 5,
    this.currentChapterIdx = 1,
    this.elapsedSeconds = 0,
    this.enabled = true,
    this.status = 'idle',
    this.statusLabel = '空闲中',
    this.lastRunAt = '',
    this.lastError = '',
    this.wordsPerHour = 4.0,
    this.targetFinishDays = 0,
    this.progressSyncMode = 'cloud_latest',
    this.onFinishAction = 'mark_stop',
    this.inSmartPlan = false,
    this.weight = 10,
    this.priority = 100,
    this.progressPct = 0.0,
    this.totalWords = 0,
    this.remainingWords = 0,
    this.etaHours = 0.0,
    this.etaDays = 0,
    this.etaDate = '',
  });

  bool get isActive => status == 'running' || status == 'queued' || status == 'stopping' || status == 'yielding';

  factory TaskItem.fromJson(Map<String, dynamic> j) => TaskItem(
        id: (j['id'] as num?)?.toInt() ?? 0,
        bookId: (j['book_id'] ?? '').toString(),
        bookTitle: (j['book_title'] ?? '').toString(),
        targetMinutes: (j['target_minutes'] as num?)?.toInt() ?? 30,
        scheduleType: (j['schedule_type'] ?? 'daily').toString(),
        cronExpr: (j['cron_expr'] ?? '0 8 * * *').toString(),
        runAt: (j['run_at'] ?? '').toString(),
        jitterMinutes: (j['jitter_minutes'] as num?)?.toInt() ?? 5,
        currentChapterIdx: (j['current_chapter_idx'] as num?)?.toInt() ?? 1,
        elapsedSeconds: (j['elapsed_seconds'] as num?)?.toInt() ?? 0,
        enabled: j['enabled'] == true || (j['enabled'] as num?)?.toInt() == 1,
        status: (j['status'] ?? 'idle').toString(),
        statusLabel: (j['status_label'] ?? statusLabelZh((j['status'] ?? 'idle').toString())).toString(),
        lastRunAt: (j['last_run_at'] ?? '').toString(),
        lastError: (j['last_error'] ?? '').toString(),
        wordsPerHour: (j['words_per_hour'] as num?)?.toDouble() ?? 4.0,
        targetFinishDays: (j['target_finish_days'] as num?)?.toInt() ?? 0,
        progressSyncMode: (j['progress_sync_mode'] ?? 'cloud_latest').toString(),
        onFinishAction: (j['on_finish_action'] ?? 'mark_stop').toString(),
        inSmartPlan: j['in_smart_plan'] == true || (j['in_smart_plan'] as num?)?.toInt() == 1,
        weight: (j['weight'] as num?)?.toInt() ?? 10,
        priority: (j['priority'] as num?)?.toInt() ?? 100,
        progressPct: (j['progress_pct'] as num?)?.toDouble() ?? 0.0,
        totalWords: (j['total_words'] as num?)?.toInt() ?? 0,
        remainingWords: (j['remaining_words'] as num?)?.toInt() ?? 0,
        etaHours: (j['eta_hours'] as num?)?.toDouble() ?? 0.0,
        etaDays: (j['eta_days'] as num?)?.toInt() ?? 0,
        etaDate: (j['eta_date'] ?? '').toString(),
      );
}

class SmartSlice {
  final int id;
  final int taskId;
  final String bookId;
  final String bookTitle;
  final String slotLabel;
  final String plannedStartAt;
  final int plannedMinutes;
  final int plannedWords;
  final int? startMinute;
  final int? endMinute;
  final String status;
  final String statusLabel;

  const SmartSlice({
    this.id = 0,
    this.taskId = 0,
    this.bookId = '',
    this.bookTitle = '',
    this.slotLabel = '',
    this.plannedStartAt = '',
    this.plannedMinutes = 25,
    this.plannedWords = 0,
    this.startMinute,
    this.endMinute,
    this.status = 'pending',
    this.statusLabel = '待执行',
  });

  factory SmartSlice.fromJson(Map<String, dynamic> j) => SmartSlice(
        id: (j['id'] as num?)?.toInt() ?? 0,
        taskId: (j['task_id'] as num?)?.toInt() ?? 0,
        bookId: (j['book_id'] ?? '').toString(),
        bookTitle: (j['book_title'] ?? '').toString(),
        slotLabel: (j['slot_label'] ?? '').toString(),
        plannedStartAt: (j['planned_start_at'] ?? '').toString(),
        plannedMinutes: (j['planned_minutes'] as num?)?.toInt() ?? 25,
        plannedWords: (j['planned_words'] as num?)?.toInt() ?? 0,
        startMinute: (j['start_minute'] as num?)?.toInt(),
        endMinute: (j['end_minute'] as num?)?.toInt(),
        status: (j['status'] ?? 'pending').toString(),
        statusLabel: (j['status_label'] ?? statusLabelZh((j['status'] ?? 'pending').toString())).toString(),
      );
}

class RunLogItem {
  final int id;
  final String bookId;
  final String bookTitle;
  final String startedAt;
  final String endedAt;
  final int actualSeconds;
  final int rounds;
  final String status;
  final String statusLabel;
  final String errorMsg;
  final int startChapterIdx;
  final int endChapterIdx;
  final String endChapterTitle;
  final double startProgressPct;
  final double endProgressPct;
  final int wordsAdvanced;
  final double wordsPerHour;
  final String triggerSource;
  final String triggerSourceLabel;

  const RunLogItem({
    required this.id,
    this.bookId = '',
    required this.bookTitle,
    required this.startedAt,
    this.endedAt = '',
    required this.actualSeconds,
    this.rounds = 0,
    required this.status,
    required this.statusLabel,
    this.errorMsg = '',
    this.startChapterIdx = 0,
    this.endChapterIdx = 0,
    this.endChapterTitle = '',
    this.startProgressPct = 0.0,
    this.endProgressPct = 0.0,
    this.wordsAdvanced = 0,
    this.wordsPerHour = 0.0,
    this.triggerSource = 'manual',
    this.triggerSourceLabel = '手动开刷',
  });

  factory RunLogItem.fromJson(Map<String, dynamic> j) => RunLogItem(
        id: (j['id'] as num?)?.toInt() ?? 0,
        bookId: (j['book_id'] ?? '').toString(),
        bookTitle: (j['book_title'] ?? j['book_id'] ?? '').toString(),
        startedAt: (j['started_at'] ?? '').toString(),
        endedAt: (j['ended_at'] ?? '').toString(),
        actualSeconds: (j['actual_seconds'] as num?)?.toInt() ?? 0,
        rounds: (j['rounds'] as num?)?.toInt() ?? 0,
        status: (j['status'] ?? 'completed').toString(),
        statusLabel: (j['status_label'] ?? statusLabelZh((j['status'] ?? '').toString())).toString(),
        errorMsg: (j['error_msg'] ?? '').toString(),
        startChapterIdx: (j['start_chapter_idx'] as num?)?.toInt() ?? 0,
        endChapterIdx: (j['end_chapter_idx'] as num?)?.toInt() ?? 0,
        endChapterTitle: (j['end_chapter_title'] ?? '').toString(),
        startProgressPct: (j['start_progress_pct'] as num?)?.toDouble() ?? 0.0,
        endProgressPct: (j['end_progress_pct'] as num?)?.toDouble() ?? 0.0,
        wordsAdvanced: (j['words_advanced'] as num?)?.toInt() ?? 0,
        wordsPerHour: (j['words_per_hour'] as num?)?.toDouble() ?? 0.0,
        triggerSource: (j['trigger_source'] ?? 'manual').toString(),
        triggerSourceLabel: (j['trigger_source_label'] ?? triggerSourceLabelZh((j['trigger_source'] ?? 'manual').toString())).toString(),
      );
}

class ProgressBookItem {
  final String bookId;
  final String bookTitle;
  final String author;
  final String coverUrl;
  final int taskId;
  final String status;
  final String statusLabel;
  final double progressPct;
  final int totalWords;
  final int remainingWords;
  final int currentChapterIdx;
  final int chapterCount;
  final double wordsPerHour;
  final int targetMinutes;
  final double etaHours;
  final bool isFinished;
  final int elapsedSeconds;
  final String lastRunAt;
  final String lastError;

  const ProgressBookItem({
    required this.bookId,
    required this.bookTitle,
    this.author = '',
    this.coverUrl = '',
    this.taskId = 0,
    this.status = 'idle',
    this.statusLabel = '空闲中',
    this.progressPct = 0.0,
    this.totalWords = 0,
    this.remainingWords = 0,
    this.currentChapterIdx = 0,
    this.chapterCount = 0,
    this.wordsPerHour = 4.0,
    this.targetMinutes = 60,
    this.etaHours = 0.0,
    this.isFinished = false,
    this.elapsedSeconds = 0,
    this.lastRunAt = '',
    this.lastError = '',
  });

  bool get isActive => status == 'running' || status == 'queued' || status == 'stopping' || status == 'yielding';

  factory ProgressBookItem.fromJson(Map<String, dynamic> j) => ProgressBookItem(
        bookId: (j['book_id'] ?? '').toString(),
        bookTitle: (j['book_title'] ?? '').toString(),
        author: (j['author'] ?? '').toString(),
        coverUrl: (j['cover_url'] ?? '').toString(),
        taskId: (j['task_id'] as num?)?.toInt() ?? 0,
        status: (j['status'] ?? 'idle').toString(),
        statusLabel: (j['status_label'] ?? statusLabelZh((j['status'] ?? 'idle').toString())).toString(),
        progressPct: (j['progress_pct'] as num?)?.toDouble() ?? 0.0,
        totalWords: (j['total_words'] as num?)?.toInt() ?? 0,
        remainingWords: (j['remaining_words'] as num?)?.toInt() ?? 0,
        currentChapterIdx: (j['current_chapter_idx'] as num?)?.toInt() ?? 0,
        chapterCount: (j['chapter_count'] as num?)?.toInt() ?? 0,
        wordsPerHour: (j['words_per_hour'] as num?)?.toDouble() ?? 4.0,
        targetMinutes: (j['target_minutes'] as num?)?.toInt() ?? 60,
        etaHours: (j['eta_hours'] as num?)?.toDouble() ?? 0.0,
        isFinished: j['is_finished'] == true || (j['is_finished'] as num?)?.toInt() == 1,
        elapsedSeconds: (j['elapsed_seconds'] as num?)?.toInt() ?? 0,
        lastRunAt: (j['last_run_at'] ?? '').toString(),
        lastError: (j['last_error'] ?? '').toString(),
      );
}

class IdleRandomState {
  final bool enabled;
  final double dailyHours;
  final int dailyBudgetMinutes;
  final int allocatedMinutes;
  final int poolBooksCount;
  final SmartSlice? nextSlice;

  const IdleRandomState({
    this.enabled = false,
    this.dailyHours = 2.0,
    this.dailyBudgetMinutes = 120,
    this.allocatedMinutes = 0,
    this.poolBooksCount = 0,
    this.nextSlice,
  });

  factory IdleRandomState.fromJson(Map<String, dynamic> j) => IdleRandomState(
        enabled: j['enabled'] == true,
        dailyHours: (j['daily_hours'] as num?)?.toDouble() ?? 2.0,
        dailyBudgetMinutes: (j['daily_budget_minutes'] as num?)?.toInt() ?? 120,
        allocatedMinutes: (j['allocated_minutes'] as num?)?.toInt() ?? 0,
        poolBooksCount: (j['pool_books_count'] as num?)?.toInt() ?? 0,
        nextSlice: j['next_slice'] is Map<String, dynamic> ? SmartSlice.fromJson(j['next_slice'] as Map<String, dynamic>) : null,
      );
}

class BookReadingSummary {
  final int totalSessions;
  final int validSessions;
  final int totalSeconds;
  final int totalRounds;
  final int totalWordsAdvanced;
  final int cloudReadingSeconds;
  final double remainingHours;
  final int remainingWords;
  final double wordsPerHour;
  final String lastRunAt;

  const BookReadingSummary({
    this.totalSessions = 0,
    this.validSessions = 0,
    this.totalSeconds = 0,
    this.totalRounds = 0,
    this.totalWordsAdvanced = 0,
    this.cloudReadingSeconds = 0,
    this.remainingHours = 0.0,
    this.remainingWords = 0,
    this.wordsPerHour = 4.0,
    this.lastRunAt = '',
  });

  factory BookReadingSummary.fromJson(Map<String, dynamic> j) => BookReadingSummary(
        totalSessions: (j['total_sessions'] as num?)?.toInt() ?? 0,
        validSessions: (j['valid_sessions'] as num?)?.toInt() ?? 0,
        totalSeconds: (j['total_seconds'] as num?)?.toInt() ?? 0,
        totalRounds: (j['total_rounds'] as num?)?.toInt() ?? 0,
        totalWordsAdvanced: (j['total_words_advanced'] as num?)?.toInt() ?? 0,
        cloudReadingSeconds: (j['cloud_reading_seconds'] as num?)?.toInt() ?? 0,
        remainingHours: (j['remaining_hours'] as num?)?.toDouble() ?? 0.0,
        remainingWords: (j['remaining_words'] as num?)?.toInt() ?? 0,
        wordsPerHour: (j['words_per_hour'] as num?)?.toDouble() ?? 4.0,
        lastRunAt: (j['last_run_at'] ?? '').toString(),
      );
}

class BookDetailData {
  final BookItem book;
  final BookReadingSummary summary;
  final List<TaskItem> tasks;
  final List<RunLogItem> logs;

  const BookDetailData({
    required this.book,
    required this.summary,
    this.tasks = const [],
    this.logs = const [],
  });

  factory BookDetailData.fromJson(Map<String, dynamic> j) => BookDetailData(
        book: BookItem.fromJson((j['book'] as Map<String, dynamic>?) ?? const {}),
        summary: BookReadingSummary.fromJson((j['summary'] as Map<String, dynamic>?) ?? const {}),
        tasks: (j['tasks'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(TaskItem.fromJson).toList(),
        logs: (j['logs'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(RunLogItem.fromJson).toList(),
      );
}

class AccountInfo {
  final String name;
  final String avatar;
  final String status;

  const AccountInfo({required this.name, this.avatar = '', this.status = 'valid'});

  factory AccountInfo.fromJson(Map<String, dynamic> j) => AccountInfo(
        name: (j['name'] ?? '微信读书用户').toString(),
        avatar: (j['avatar'] ?? '').toString(),
        status: (j['status'] ?? 'valid').toString(),
      );
}

class DailyPoint {
  final String label;
  final String date;
  final int seconds;

  const DailyPoint({required this.label, required this.date, required this.seconds});

  factory DailyPoint.fromJson(Map<String, dynamic> j) => DailyPoint(
        label: (j['label'] ?? '').toString(),
        date: (j['date'] ?? '').toString(),
        seconds: (j['seconds'] as num?)?.toInt() ?? 0,
      );
}

class DashboardData {
  final AccountInfo? account;
  final bool wrpaOk;
  final int todaySeconds;
  final int autoTodaySeconds;
  final int manualTodaySeconds;
  final int dailyGoalMinutes;
  final int tasksCount;
  final int booksCount;
  final int serverTimeMs;
  final List<TaskItem> runningTasks;
  final List<ProgressBookItem> progressBooks;
  final IdleRandomState idleRandom;
  final List<RunLogItem> recentLogs;
  final GuardState guard;
  final List<SmartSlice> smartPlanToday;

  const DashboardData({
    this.account,
    this.wrpaOk = false,
    this.todaySeconds = 0,
    this.autoTodaySeconds = 0,
    this.manualTodaySeconds = 0,
    this.dailyGoalMinutes = 60,
    this.tasksCount = 0,
    this.booksCount = 0,
    this.serverTimeMs = 0,
    this.runningTasks = const [],
    this.progressBooks = const [],
    this.idleRandom = const IdleRandomState(),
    this.recentLogs = const [],
    this.guard = const GuardState(),
    this.smartPlanToday = const [],
  });

  factory DashboardData.fromJson(Map<String, dynamic> j) => DashboardData(
        account: j['account'] is Map<String, dynamic> ? AccountInfo.fromJson(j['account'] as Map<String, dynamic>) : null,
        wrpaOk: j['wrpa_ok'] == true,
        todaySeconds: (j['today_seconds'] as num?)?.toInt() ?? 0,
        autoTodaySeconds: (j['auto_today_seconds'] as num?)?.toInt() ?? 0,
        manualTodaySeconds: (j['manual_today_seconds'] as num?)?.toInt() ?? 0,
        dailyGoalMinutes: (j['daily_goal_minutes'] as num?)?.toInt() ?? 60,
        tasksCount: (j['tasks_count'] as num?)?.toInt() ?? 0,
        booksCount: (j['books_count'] as num?)?.toInt() ?? 0,
        serverTimeMs: (j['server_time_ms'] as num?)?.toInt() ?? DateTime.now().millisecondsSinceEpoch,
        runningTasks: (j['running_tasks'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(TaskItem.fromJson).toList(),
        progressBooks: (j['progress_books'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(ProgressBookItem.fromJson).toList(),
        idleRandom: j['idle_random'] is Map<String, dynamic> ? IdleRandomState.fromJson(j['idle_random'] as Map<String, dynamic>) : const IdleRandomState(),
        recentLogs: (j['recent_logs'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(RunLogItem.fromJson).toList(),
        guard: j['guard'] is Map<String, dynamic> ? GuardState.fromJson(j['guard'] as Map<String, dynamic>) : const GuardState(),
        smartPlanToday: (j['smart_plan_today'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(SmartSlice.fromJson).toList(),
      );
}

class SmartPlanData {
  final bool enabled;
  final String preset;
  final String strategy;
  final int dailyBudgetMinutes;
  final int dailyHardCapMinutes;
  final bool countManualTowardGoal;
  final List<TimeSlot> slots;
  final List<SmartSlice> slices;
  final GuardState guard;
  final int allocatedMinutes;
  final int alreadyTodayMinutes;
  final String capacityWarning;

  const SmartPlanData({
    this.enabled = false,
    this.preset = 'idle_mix',
    this.strategy = 'deadline',
    this.dailyBudgetMinutes = 120,
    this.dailyHardCapMinutes = 360,
    this.countManualTowardGoal = true,
    this.slots = const [],
    this.slices = const [],
    this.guard = const GuardState(),
    this.allocatedMinutes = 0,
    this.alreadyTodayMinutes = 0,
    this.capacityWarning = '',
  });

  factory SmartPlanData.fromJson(Map<String, dynamic> j) {
    final prev = j['preview'] is Map<String, dynamic> ? j['preview'] as Map<String, dynamic> : <String, dynamic>{};
    final todayRaw = (j['today_slices'] as List<dynamic>? ?? []);
    final prevRaw = (prev['slices'] as List<dynamic>? ?? []);
    final chosen = todayRaw.isNotEmpty ? todayRaw : prevRaw;
    return SmartPlanData(
      enabled: j['smart_plan_enabled'] == true,
      preset: (j['smart_preset'] ?? 'idle_mix').toString(),
      strategy: (j['smart_strategy'] ?? 'deadline').toString(),
      dailyBudgetMinutes: (j['smart_daily_budget_minutes'] as num?)?.toInt() ?? 120,
      dailyHardCapMinutes: (j['smart_daily_hard_cap_minutes'] as num?)?.toInt() ?? 360,
      countManualTowardGoal: j['count_manual_reading_toward_goal'] != false,
      slots: (j['smart_slots'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(TimeSlot.fromJson).toList(),
      slices: chosen.whereType<Map<String, dynamic>>().map(SmartSlice.fromJson).toList(),
      guard: j['guard'] is Map<String, dynamic> ? GuardState.fromJson(j['guard'] as Map<String, dynamic>) : const GuardState(),
      allocatedMinutes: (prev['allocated_minutes'] as num?)?.toInt() ?? 0,
      alreadyTodayMinutes: (prev['already_today_minutes'] as num?)?.toInt() ?? 0,
      capacityWarning: (prev['capacity_warning'] ?? '').toString(),
    );
  }
}

class SpeedEstimate {
  final int totalWords;
  final int remainingWords;
  final double wordsPerHour;
  final bool exceededCap;
  final double remainingHours;
  final int remainingDays;
  final String riskLevel;
  final String riskLabel;

  const SpeedEstimate({
    required this.totalWords,
    required this.remainingWords,
    required this.wordsPerHour,
    required this.exceededCap,
    required this.remainingHours,
    required this.remainingDays,
    required this.riskLevel,
    required this.riskLabel,
  });
}

SpeedEstimate estimateReadingPlanLocal({
  required int totalWords,
  int readWords = 0,
  double wordsPerHour = 4.0,
  int targetFinishDays = 0,
  int dailyMinutes = 60,
}) {
  final totalW = math.max(0, totalWords);
  final readW = math.min(totalW, math.max(0, readWords));
  final remW = math.max(0, totalW - readW);
  final dMin = math.max(1, dailyMinutes);
  double wph = wordsPerHour;
  if (targetFinishDays > 0 && remW > 0) {
    final budgetH = (targetFinishDays * dMin) / 60.0;
    if (budgetH > 0) wph = (remW / 10000.0) / budgetH;
  }
  final exceeded = wph > 50.0;
  final clamped = (wph.clamp(0.3, 50.0) * 100).round() / 100.0;
  final remH = remW > 0 ? (((remW / 10000.0) / clamped) * 100).round() / 100.0 : 0.0;
  final remDays = remH > 0 ? ((remH * 60.0) / dMin).ceil() : 0;
  final level = clamped <= 5.0 ? 'realistic' : (clamped <= 12.0 ? 'fast' : 'extreme');
  final label = level == 'realistic' ? '拟真精读' : (level == 'fast' ? '高效速读' : '极速推进');
  return SpeedEstimate(
    totalWords: totalW,
    remainingWords: remW,
    wordsPerHour: clamped,
    exceededCap: exceeded,
    remainingHours: remH,
    remainingDays: remDays,
    riskLevel: level,
    riskLabel: label,
  );
}

String fmtSec(int sec) {
  final s = math.max(0, sec);
  final h = s ~/ 3600;
  final m = (s % 3600) ~/ 60;
  final r = s % 60;
  if (h > 0) return '$h小时$m分';
  if (m > 0) return '$m分$r秒';
  return '$r秒';
}

String fmtHoursBar(int sec) {
  final s = math.max(0, sec);
  if (s <= 0) return '0';
  final h = s / 3600.0;
  if (h >= 10.0) return '${h.toStringAsFixed(1)}h';
  if (h >= 1.0) return '${h.toStringAsFixed(1)}h';
  final m = (s / 60.0).round();
  if (m >= 6) return '${h.toStringAsFixed(1)}h';
  return '<0.1h';
}

String fmtDurationHours(int minutes) {
  final m = math.max(0, minutes);
  if (m <= 0) return '0h';
  final h = m / 60.0;
  if ((h - h.roundToDouble()).abs() < 0.01) {
    return '${h.round()}h';
  }
  return '${h.toStringAsFixed(1)}h';
}

String fmtSecHours(int sec) {
  final s = math.max(0, sec);
  if (s <= 0) return '0h';
  final h = s / 3600.0;
  if (h >= 1.0) return '${h.toStringAsFixed(1)}小时';
  final m = (s / 60.0).round();
  if (m >= 1) return '${h.toStringAsFixed(1)}小时';
  return '$s秒';
}

String fmtWords(int w) {
  if (w >= 10000) return '${(w / 10000.0).toStringAsFixed(1)} 万字';
  if (w > 0) return '$w 字';
  return '获取字数中';
}

String triggerSourceLabelZh(String src) {
  const map = {
    'manual': '手动开刷',
    'daily': '每日定时',
    'once': '单次定时',
    'idle_random': '空闲随机',
    'smart_slice': '自动排程',
    'queue_next': '自动切下本',
  };
  return map[src] ?? src;
}

String statusLabelZh(String status) {
  const map = {
    'idle': '空闲中',
    'queued': '排队中',
    'running': '刷读中',
    'yielding': '手读暂停中',
    'stopping': '停止中',
    'stopped': '已停止',
    'completed': '已完成',
    'failed': '执行失败',
    'paused_auth_expired': '需扫码续期',
    'interrupted': '已中断',
    'pending': '待执行',
    'skipped': '已跳过',
    'cancelled': '已取消',
  };
  return map[status] ?? status;
}
