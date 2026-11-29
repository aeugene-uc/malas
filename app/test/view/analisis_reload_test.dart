import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/auth_repository.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/mock_transaction_store.dart';
import 'package:malas/main.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';
import 'package:provider/provider.dart';

import '../support/recording_adapter.dart';

void main() {
  testWidgets('analisisLoadsAgainEachTimeItsTabOpens', (tester) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    final adapter = RecordingAdapter(
      bodiesByRoute: {...mockBodiesByRoute, ...MockTransactionStore().routes},
    );
    await tester.pumpWidget(
      MalasApp(
        apiClient: ApiClient(
          Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
        ),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
    int countSummaryLoads() =>
        adapter.requests.where((r) => r.path == '/analytics/summary').length;
    // Through the shell's ViewModel, so the test holds for any nav bar.
    Future<void> openTab(AppTab tab) async {
      tester
          .element(find.byType(IndexedStack))
          .read<AppShellViewModel>()
          .selectTab(tab);
      await tester.pumpAndSettle();
    }

    await openTab(AppTab.analisis);
    final loadsOnFirstOpen = countSummaryLoads();
    await openTab(AppTab.beranda);
    await openTab(AppTab.analisis);

    expect(countSummaryLoads(), loadsOnFirstOpen + 1);
  });
}
