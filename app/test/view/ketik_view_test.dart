import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_api_adapter.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/store_repository.dart';
import 'package:malas/data/unsent_drafts_store.dart';
import 'package:malas/view/ketik/ketik_view.dart';
import 'package:malas/view/theme/lip.dart';
import 'package:malas/view/theme/parts.dart';
import 'package:malas/view/theme/tokens.dart';
import 'package:provider/provider.dart';

import '../support/signal_adapter.dart';

void main() {
  testWidgets('aTypedAmountSavesAtOnceWithoutBatal', (tester) async {
    var changeCount = 0;
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))
        ..httpClientAdapter = MockApiAdapter(bodiesByRoute: mockBodiesByRoute),
    );
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider(create: (_) => StoreRepository(apiClient)),
          Provider(create: (_) => DraftRepository(apiClient)),
          Provider(
            create: (_) =>
                UnsentDraftsStore(const FlutterSecureStorage())
                  ..storeId = 'store-1',
          ),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => openKetik(
                  context,
                  businessToday: '2026-11-16',
                  onChanged: () => changeCount++,
                ),
                child: const Text('ketik'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('ketik'));
    await tester.pumpAndSettle();

    expect(find.widgetWithText(SelectChip, 'Penjualan'), findsOneWidget);
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .onPressed,
      isNull,
    );

    await tester.enterText(find.byType(TextField).first, '1200000');
    await tester.pump();

    expect(find.text('1.200.000'), findsOneWidget);

    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();

    expect(find.text('Tersimpan'), findsOneWidget);
    expect(find.text('Batal'), findsNothing);
    expect(changeCount, 1);
  });

  testWidgets('pickedAndNewItemsAddUpAndSaveTogether', (tester) async {
    var changeCount = 0;
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))
        ..httpClientAdapter = MockApiAdapter(bodiesByRoute: mockBodiesByRoute),
    );
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider(create: (_) => StoreRepository(apiClient)),
          Provider(create: (_) => DraftRepository(apiClient)),
          Provider(
            create: (_) =>
                UnsentDraftsStore(const FlutterSecureStorage())
                  ..storeId = 'store-1',
          ),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => openKetik(
                  context,
                  businessToday: '2026-11-16',
                  onChanged: () => changeCount++,
                ),
                child: const Text('ketik'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('ketik'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Tambah barang'));
    await tester.pumpAndSettle();

    // Jual and Beli share the same unified item list.
    expect(find.text('Gas'), findsOneWidget);

    await tester.tap(find.text('Nasi goreng'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tambah barang'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'kopi susu');
    await tester.pump();
    await tester.tap(find.text('Tambah "Kopi Susu"'));
    await tester.pumpAndSettle();

    // A new item has no price, so Ubah baris opens at once.
    expect(find.text('Ubah baris'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextField, 'Total'), '8000');
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    expect(find.text('Kopi Susu'), findsOneWidget);
    expect(find.text('Baru'), findsOneWidget);
    expect(find.text('Rp 23.000'), findsOneWidget);

    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();

    expect(find.text('Tersimpan'), findsOneWidget);
    expect(changeCount, 1);
  });

  testWidgets('cobaLagiFetchesCategoriesThatNeverArrived', (tester) async {
    final adapter = SignalAdapter()..isOffline = true;
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
    );
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider(create: (_) => StoreRepository(apiClient)),
          Provider(create: (_) => DraftRepository(apiClient)),
          Provider(
            create: (_) =>
                UnsentDraftsStore(const FlutterSecureStorage())
                  ..storeId = 'store-1',
          ),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => openKetik(
                  context,
                  businessToday: '2026-11-16',
                  onChanged: () {},
                ),
                child: const Text('ketik'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('ketik'));
    await tester.pumpAndSettle();

    expect(find.text('Tidak ada koneksi'), findsOneWidget);
    expect(find.widgetWithText(SelectChip, 'Penjualan'), findsNothing);

    adapter.isOffline = false;
    await tester.tap(find.text('Coba lagi'));
    await tester.pumpAndSettle();

    expect(find.text('Tidak ada koneksi'), findsNothing);
    expect(find.widgetWithText(SelectChip, 'Penjualan'), findsOneWidget);
  });

  testWidgets('showsCategorySkeletonsWhileLoadingAndLoadingButtonWhileSaving', (
    tester,
  ) async {
    final categoriesGate = Completer<void>();
    final saveGate = Completer<void>();
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))
        ..httpClientAdapter = _GatedAdapter(
          categoriesGate: categoriesGate,
          saveGate: saveGate,
        ),
    );
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider(create: (_) => StoreRepository(apiClient)),
          Provider(create: (_) => DraftRepository(apiClient)),
          Provider(
            create: (_) =>
                UnsentDraftsStore(const FlutterSecureStorage())
                  ..storeId = 'store-1',
          ),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => openKetik(
                  context,
                  businessToday: '2026-11-16',
                  onChanged: () {},
                ),
                child: const Text('ketik'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('ketik'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    final skeletons = tester
        .widgetList<SkeletonBlock>(find.byType(SkeletonBlock))
        .toList();
    expect(skeletons.length, 5);
    expect(
      [for (final block in skeletons) block.width],
      [96.0, 120.0, 88.0, 132.0, 104.0],
    );
    expect(
      skeletons.every(
        (block) =>
            block.height == MalasSize.touch && block.radius == MalasRadius.chip,
      ),
      isTrue,
    );
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .isLoading,
      isFalse,
    );

    categoriesGate.complete();
    await tester.pumpAndSettle();

    expect(find.byType(SkeletonBlock), findsNothing);
    await tester.enterText(find.byType(TextField).first, '50000');
    await tester.pump();
    await tester.tap(find.text('Simpan'));
    await tester.pump();

    final savingButton = tester.widget<LipButton>(
      find.widgetWithText(LipButton, 'Menyimpan…'),
    );
    expect(savingButton.isLoading, isTrue);

    saveGate.complete();
    await tester.pumpAndSettle();

    expect(find.text('Tersimpan'), findsOneWidget);
  });
}

class _GatedAdapter implements HttpClientAdapter {
  _GatedAdapter({required this.categoriesGate, required this.saveGate});

  final MockApiAdapter _mock = MockApiAdapter(bodiesByRoute: mockBodiesByRoute);
  final Completer<void> categoriesGate;
  final Completer<void> saveGate;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (options.method == 'GET' && options.path.endsWith('/categories')) {
      await categoriesGate.future;
    }
    if (options.method == 'POST' && options.path.endsWith('/transactions')) {
      await saveGate.future;
    }
    return _mock.fetch(options, requestStream, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}
