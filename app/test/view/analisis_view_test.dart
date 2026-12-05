import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/auth_repository.dart';
import 'package:malas/main.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';

void main() {
  testWidgets('theAnalisisTabShowsTheSummaryAndBothLists', (tester) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.6;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MalasApp(
        apiClient: buildApiClient(baseUrl: ''),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey(AppTab.analisis)));
    await tester.pumpAndSettle();

    expect(find.bySemanticsLabel('+Rp 8.640.000'), findsOneWidget);
    expect(find.text('Hari dicatat'), findsOneWidget);
    expect(find.text('10 dari 15'), findsOneWidget);
    expect(find.text('Masuk per barang'), findsOneWidget);
    // Also named in the weekday sections below the list.
    expect(find.text('Nasi goreng'), findsWidgets);
  });

  testWidgets('showsTheBestAndWorstItemsAndDaysWithoutOverflowOnANarrowPhone', (
    tester,
  ) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    // 360 dp wide, the narrowest phone the app supports.
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MalasApp(
        apiClient: buildApiClient(baseUrl: ''),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey(AppTab.analisis)));
    await tester.pumpAndSettle();

    final list = find.byType(Scrollable).first;
    await tester.scrollUntilVisible(
      find.text('Hari terbaik'),
      200,
      scrollable: list,
    );
    expect(find.text('Barang terlaris'), findsOneWidget);
    expect(find.text('Barang tersepi'), findsOneWidget);
    expect(find.text('Rp 1.040.000/hari'), findsOneWidget);
    expect(find.text('Rp 1.025.000'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Masuk barang per hari'),
      200,
      scrollable: list,
    );
    // The table sits under its header; semantics only cover what is on screen.
    await tester.drag(list, const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(find.text('Masuk per hari'), findsOneWidget);
    expect(find.text('Masuk per hari dalam seminggu'), findsOneWidget);
    expect(
      find.bySemanticsLabel('Nasi goreng Senin Rp 839.000'),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });
}
