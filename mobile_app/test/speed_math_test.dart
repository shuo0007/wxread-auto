import 'package:flutter_test/flutter_test.dart';
import 'package:wxread_auto/models/models.dart';

void main() {
  test('700w book forward and reverse speed estimation matches backend', () {
    final fwd = estimateReadingPlanLocal(
      totalWords: 7000000,
      readWords: 0,
      wordsPerHour: 4.0,
      dailyMinutes: 120,
    );
    expect(fwd.remainingHours, 175.0);
    expect(fwd.remainingDays, 88);
    expect(fwd.riskLevel, 'realistic');

    final rev = estimateReadingPlanLocal(
      totalWords: 7000000,
      readWords: 0,
      targetFinishDays: 30,
      dailyMinutes: 120,
    );
    expect(rev.wordsPerHour, closeTo(11.67, 0.02));
    expect(rev.riskLevel, 'fast');
    expect(rev.exceededCap, isFalse);

    final capped = estimateReadingPlanLocal(
      totalWords: 7000000,
      readWords: 0,
      targetFinishDays: 3,
      dailyMinutes: 60,
    );
    expect(capped.wordsPerHour, 50.0);
    expect(capped.exceededCap, isTrue);
  });

  test('fmtWords and fmtSec formatting', () {
    expect(fmtWords(7000000), '700.0 万字');
    expect(fmtWords(3200), '3200 字');
    expect(fmtSec(3725), '1小时2分');
    expect(statusLabelZh('yielding'), '避让手机中');
  });
}
