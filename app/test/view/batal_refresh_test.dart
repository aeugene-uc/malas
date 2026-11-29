import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/auth_repository.dart';
import 'package:malas/data/mock_api_adapter.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/mock_transaction_store.dart';
import 'package:malas/main.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';
import 'package:provider/provider.dart';

void main() {
  testWidgets('batalOnAnotherTabTakesTheEntryOffTheTabShown', (tester) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.6;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MalasApp(
        apiClient: ApiClient(
          Dio(BaseOptions(baseUrl: 'http://mock'))
            ..httpClientAdapter = MockApiAdapter(
              bodiesByRoute: {
                ...mockBodiesByRoute,
                ...MockTransactionStore().routes,
              },
            ),
        ),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();

    // Ketik is reached by holding the nav mic (DESIGN.md §4.1).
    await tester.longPress(find.bySemanticsLabel('Bicara').first);
    await settle(tester);
    await tester.tap(find.text('Ketik'));
    await settle(tester);
    await tester.enterText(find.byType(TextField), '7777');
    await tester.pump();
    await tester.tap(find.text('Simpan'));
    await settle(tester);

    // Catatan, opened while the Tersimpan toast still shows.
    tester
        .element(find.byType(IndexedStack))
        .read<AppShellViewModel>()
        .selectTab(AppTab.catatan);
    await settle(tester);
    expect(find.bySemanticsLabel('+Rp 7.777'), findsWidgets);

    await tester.tap(find.text('Batal'));
    await settle(tester);

    expect(find.bySemanticsLabel('+Rp 7.777'), findsNothing);
  });
}

/// The mock adapter answers on real async, which the test clock does not
/// run, so each step gets a real moment before the frames settle.
Future<void> settle(WidgetTester tester) async {
  for (var step = 0; step < 2; step++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 200)),
    );
    await tester.pumpAndSettle();
  }
}
