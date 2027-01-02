import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wxread_auto/main.dart';
import 'package:wxread_auto/models/models.dart';
import 'package:wxread_auto/state/app_store.dart';
import 'package:wxread_auto/widgets/dual_ring_gauge.dart';
import 'package:wxread_auto/widgets/gantt_timeline_24h.dart';

void main() {
  testWidgets('Server login page renders cleanly with default node', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore();
    await tester.runAsync(() => store.init());
    await tester.pumpWidget(WxReadAutoApp(store: store));
    await tester.pumpAndSettle();

    expect(find.text('wxread-auto'), findsOneWidget);
    expect(find.text('登录服务器'), findsOneWidget);
    store.dispose();
  });

  testWidgets('DualRingGauge and GanttTimeline24h paint without error', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              DualRingGauge(outerProgress: 0.72, innerProgress: 0.5),
              GanttTimeline24h(
                allowedSlots: [TimeSlot(label: '夜间', start: '00:30', end: '07:30')],
                dndSlots: [TimeSlot(label: '晚间', start: '19:00', end: '23:59')],
                slices: [SmartSlice(bookTitle: '测试书', plannedMinutes: 30, startMinute: 60, endMinute: 90)],
              ),
            ],
          ),
        ),
      ),
    );
    expect(find.text('72%'), findsOneWidget);
    expect(find.text('12:00'), findsOneWidget);
  });
}
