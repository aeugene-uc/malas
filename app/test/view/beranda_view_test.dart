import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_api_adapter.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/unsent_drafts_store.dart';
import 'package:malas/model/transaction.dart';
import 'package:malas/view/beranda/beranda_view.dart';
import 'package:malas/view/format.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';
import 'package:provider/provider.dart';

void main() {
  testWidgets('reopensADraftKeptOnThePhoneWithCobaLagiAndClearsItOnceSaved', (
    tester,
  ) async {
    await _pumpBeranda(
      tester,
      mockBodiesByRoute,
      phoneStorage: _phoneWithAnUnsentDraft(),
    );

    expect(find.text('Belum tersimpan'), findsOneWidget);
    expect(find.text('Coba lagi'), findsOneWidget);

    await tester.tap(find.text('Coba lagi'));
    await tester.pumpAndSettle();

    expect(find.text('Tersimpan'), findsOneWidget);
    expect(
      await const FlutterSecureStorage().read(
        key: UnsentDraftsStore.storageKey,
      ),
      isNull,
    );

    // Let the Tersimpan toast run out, so no timer outlives the test.
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
  });

  testWidgets('showsTodayComparisonsCardsAndEntries', (tester) async {
    await _pumpBeranda(tester, mockBodiesByRoute);

    expect(find.bySemanticsLabel('Rp 420.000'), findsOneWidget);
    expect(find.bySemanticsLabel('\u2212Rp 150.000'), findsOneWidget);
    expect(find.text('Kemarin Rp 1.020.000'), findsOneWidget);
    expect(find.text('Selasa lalu Rp 790.000'), findsOneWidget);
    expect(find.text('Gas naik 12% dari pembelian terakhir'), findsOneWidget);
    expect(find.text('Belum dicatat: Sen'), findsOneWidget);
    expect(find.bySemanticsLabel('Piutang Rp 240.000'), findsOneWidget);
    expect(find.bySemanticsLabel('Utang Rp 1.200.000'), findsOneWidget);
    expect(find.bySemanticsLabel('Jatuh tempo 2 hari ini'), findsOneWidget);
    expect(find.text('3 menunggu dibaca'), findsOneWidget);
    // Item names as the title; the quantity goes in the meta (DESIGN.md §3).
    expect(find.text('Nasi goreng, Es teh'), findsOneWidget);
    expect(find.bySemanticsLabel('+Rp 42.000'), findsOneWidget);
    expect(find.text('Lihat semua'), findsOneWidget);
  });

  testWidgets('showsTheNewDayWhenTheAppIsOpenedAgainTheNextMorning', (
    tester,
  ) async {
    final bodiesByRoute = Map<String, Object>.of(mockBodiesByRoute);
    await _pumpBeranda(tester, bodiesByRoute);
    final home = bodiesByRoute['GET /home']! as Map<String, Object?>;
    bodiesByRoute['GET /home'] = {
      ...home,
      'today': {'date': '2026-11-12', 'masuk': 0, 'keluar': 0},
    };
    expect(find.text('Kam, 12 Nov'), findsNothing);

    for (final state in [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pumpAndSettle();

    expect(find.text('Kam, 12 Nov'), findsOneWidget);
  });

  testWidgets('lihatSemuaOpensTheCatatanTab', (tester) async {
    final appShell = AppShellViewModel();
    await _pumpBeranda(tester, mockBodiesByRoute, appShell: appShell);

    await tester.scrollUntilVisible(find.text('Lihat semua'), 200);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Lihat semua'));
    await tester.pumpAndSettle();

    expect(appShell.selectedTab, AppTab.catatan);
  });

  testWidgets('leavesOutCardsTheServerLeftOut', (tester) async {
    await _pumpBeranda(tester, const {
      'GET /home': {
        'today': {'date': '2026-11-11', 'masuk': 0, 'keluar': 0},
        'comparisons': <Object>[],
        'cards': {'utang': 50000},
        'entries': <Object>[],
      },
    });

    expect(find.bySemanticsLabel('Utang Rp 50.000'), findsOneWidget);
    expect(find.textContaining('Piutang'), findsNothing);
    expect(find.textContaining('Belum dicatat'), findsNothing);
    expect(find.textContaining('Jatuh tempo'), findsNothing);
    expect(find.textContaining('menunggu dibaca'), findsNothing);
    expect(find.text('Hari ini'), findsNothing);
  });

  testWidgets('offersCobaLagiWhenTheFirstLoadFails', (tester) async {
    await _pumpBeranda(tester, const {});

    expect(find.text('Mock belum ada: GET /home'), findsOneWidget);
    expect(find.text('Coba lagi'), findsOneWidget);
  });

  test('describeEntryPutsThePersonFirstAndNamesABareAmountByCategory', () {
    const entry = Transaction(
      id: 'trx-2',
      businessDate: '2026-11-11',
      direction: Direction.masuk,
      total: 30000,
      paid: 0,
      remaining: 30000,
      editCount: 0,
      hasRetur: false,
      person: NamedRef(id: 'person-1', name: 'Pak Budi'),
      lines: [
        TransactionLine(
          id: 'line-9',
          item: null,
          category: NamedRef(id: 'cat-1', name: 'Penjualan'),
          quantity: null,
          unit: null,
          unitPrice: null,
          lineTotal: 30000,
          discount: 0,
        ),
      ],
    );

    expect(describeEntry(entry), 'Pak Budi · Penjualan');
  });
}

Future<void> _pumpBeranda(
  WidgetTester tester,
  Map<String, Object> bodiesByRoute, {
  Map<String, String> phoneStorage = const {},
  AppShellViewModel? appShell,
}) async {
  FlutterSecureStorage.setMockInitialValues(Map.of(phoneStorage));
  final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
    ..httpClientAdapter = MockApiAdapter(bodiesByRoute: bodiesByRoute);
  final apiClient = ApiClient(dio);
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        Provider<ApiClient>.value(value: apiClient),
        ChangeNotifierProvider.value(value: appShell ?? AppShellViewModel()),
        Provider(create: (_) => DraftRepository(apiClient)),
        Provider(
          create: (_) =>
              UnsentDraftsStore(const FlutterSecureStorage())
                ..storeId = 'store-1',
        ),
      ],
      child: const MaterialApp(home: BerandaView()),
    ),
  );
  await tester.pumpAndSettle();
}

/// A draft from yesterday whose Simpan failed before the app was closed.
Map<String, String> _phoneWithAnUnsentDraft() {
  final readBody = mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>;
  final draft = Map<String, Object?>.of(
    // The last mock draft has every price, so Coba lagi is on (F17).
    (readBody['drafts']! as List<Object?>).last! as Map<String, Object?>,
  )..['businessDate'] = '2026-11-10';
  return {
    UnsentDraftsStore.storageKey: jsonEncode([
      {'draft': draft, 'idempotencyKey': 'key-kept', 'storeId': 'store-1'},
    ]),
  };
}
