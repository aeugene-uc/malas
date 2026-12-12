import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/model/item.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_api_adapter.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/store_repository.dart';
import 'package:malas/data/unsent_drafts_store.dart';
import 'package:malas/model/transaction.dart';
import 'package:malas/viewmodel/ketik_view_model.dart';

void main() {
  late _KeyRecordingAdapter adapter;
  late KetikViewModel viewModel;

  setUp(() async {
    adapter = _KeyRecordingAdapter();
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
    );
    viewModel = KetikViewModel(
      storeRepository: StoreRepository(apiClient),
      draftRepository: DraftRepository(apiClient),
      businessToday: '2026-11-16',
    );
    await viewModel.loadCategories();
  });

  test('startsOnMasukWithPenjualan', () {
    expect(viewModel.direction, Direction.masuk);
    expect(viewModel.categoryId, 'cat-1');
    expect(viewModel.canSave, isFalse);
  });

  test('switchingToKeluarOffersOnlyMoneyOutCategories', () {
    viewModel.selectDirection(Direction.keluar);

    expect(
      viewModel.categoriesForDirection.every(
        (category) => category.direction == Direction.keluar,
      ),
      isTrue,
    );
    expect(viewModel.categoryId, isNot('cat-1'));
  });

  test('defaultsToPenjualanAndBarangDaganganInTheServersNameOrder', () async {
    final categoriesBody =
        mockBodiesByRoute['GET /categories']! as Map<String, Object?>;
    final categoriesByName = [...categoriesBody['categories']! as List<Object?>]
      ..sort((a, b) => _nameOf(a).compareTo(_nameOf(b)));
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))
        ..httpClientAdapter = MockApiAdapter(
          bodiesByRoute: {
            ...mockBodiesByRoute,
            'GET /categories': {'categories': categoriesByName},
          },
        ),
    );
    final sortedViewModel = KetikViewModel(
      storeRepository: StoreRepository(apiClient),
      draftRepository: DraftRepository(apiClient),
      businessToday: '2026-11-16',
    );
    await sortedViewModel.loadCategories();

    expect(sortedViewModel.categoryId, 'cat-1');

    sortedViewModel.selectDirection(Direction.keluar);

    expect(sortedViewModel.categoriesForDirection.first.name, 'Ambil pribadi');
    expect(sortedViewModel.categoryId, 'cat-fixed-3');
  });

  test('buildsOneBareAmountLinePaidInFullToday', () {
    viewModel.setAmount(1200000);

    final draft = viewModel.buildDraft().toJson();

    expect(draft.containsKey('businessDate'), isFalse);
    expect(draft['source'], 'TYPED');
    expect(draft['total'], 1200000);
    expect(draft['lines'], [
      {
        'itemId': null,
        'itemName': null,
        'categoryId': 'cat-1',
        'quantity': null,
        'unit': null,
        'unitPrice': null,
        'lineTotal': 1200000,
      },
    ]);
    expect(draft['payments'], [
      {'date': '2026-11-16', 'amount': 1200000, 'label': 'cash'},
    ]);
  });

  test('aSavedItemBringsItsUnitPriceAndCategoryPaidInFull', () {
    final nasiGoreng = viewModel.itemsForDirection.firstWhere(
      (item) => item.name == 'Nasi goreng',
    );
    viewModel.addSavedItem(nasiGoreng);

    final draft = viewModel.buildDraft().toJson();

    expect(draft['total'], 15000);
    expect(draft['lines'], [
      {
        'itemId': 'item-1',
        'itemName': 'Nasi Goreng',
        'categoryId': 'cat-1',
        'quantity': '1',
        'unit': 'porsi',
        'unitPrice': 15000,
        'lineTotal': 15000,
      },
    ]);
    expect(draft['payments'], [
      {'date': '2026-11-16', 'amount': 15000, 'label': 'cash'},
    ]);
  });

  test('aNewItemIsTitleCasedAndWaitsForAPriceBeforeSimpan', () {
    viewModel.addNewItem('  kopi   susu ');

    expect(viewModel.lines.single.itemName, 'Kopi Susu');
    expect(viewModel.canSave, isFalse);

    viewModel.editLine(lineIndex: 0, edit: (line) => line.lineTotal = 8000);

    expect(viewModel.canSave, isTrue);
    final line = viewModel.buildDraft().lines.single;
    expect(line.itemId, isNull);
    expect(line.categoryId, 'cat-1');
  });

  test('itemLinesAddUpAndARemovedLineLeavesTheTotal', () {
    final items = viewModel.itemsForDirection;
    viewModel
      ..addSavedItem(items.firstWhere((item) => item.name == 'Nasi goreng'))
      ..addSavedItem(items.firstWhere((item) => item.name == 'Es teh'));

    expect(viewModel.total, 18000);

    viewModel.removeLine(0);

    expect(viewModel.total, 3000);
    expect(viewModel.lines.single.itemName, 'Es Teh');
  });

  test('keluarSharesAllItemsAndDropsTheSoldLines', () {
    viewModel.addSavedItem(viewModel.itemsForDirection.first);

    viewModel.selectDirection(Direction.keluar);

    expect(viewModel.lines, isEmpty);
    expect(viewModel.itemsForDirection.map((item) => item.name), [
      'Nasi goreng',
      'Es teh',
      'Gas',
    ]);
  });

  test('belumBayarSavesNoPaymentAndKeepsThePersonAndDate', () {
    viewModel
      ..setAmount(50000)
      ..selectPayment(PaymentChoice.belumBayar)
      ..setPersonName(' Pak Budi ')
      ..selectDate('2026-11-15');

    final draft = viewModel.buildDraft().toJson();

    expect(draft['payments'], isEmpty);
    expect(draft['personName'], 'Pak Budi');
    expect(draft['businessDate'], '2026-11-15');
  });

  test('aQrisPaymentIsDatedOnThePickedDay', () {
    viewModel
      ..setAmount(20000)
      ..selectPayment(PaymentChoice.qris)
      ..selectDate('2026-11-14');

    expect(viewModel.buildDraft().toJson()['payments'], [
      {'date': '2026-11-14', 'amount': 20000, 'label': 'qris'},
    ]);
  });

  test('cobaLagiReusesTheKeyButAChangedAmountGetsANewOne', () async {
    adapter.isSaveFailing = true;
    viewModel.setAmount(50000);

    await viewModel.simpan();
    await viewModel.simpan();

    expect(adapter.saveKeys, hasLength(2));
    expect(adapter.saveKeys[1], adapter.saveKeys[0]);
    expect(viewModel.errorMessage, 'Tidak ada koneksi');

    adapter.isSaveFailing = false;
    viewModel.setAmount(60000);
    await viewModel.simpan();

    expect(adapter.saveKeys[2], isNot(adapter.saveKeys[0]));
    expect(viewModel.isSaved, isTrue);
  });

  test('aChangedAmountForgetsTheFailedOneKeptOnThePhone', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final store = UnsentDraftsStore(const FlutterSecureStorage())..storeId = 'store-1';
    final apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
    );
    final keptViewModel = KetikViewModel(
      storeRepository: StoreRepository(apiClient),
      draftRepository: DraftRepository(apiClient),
      businessToday: '2026-11-16',
      unsentDraftsStore: store,
    );
    await keptViewModel.loadCategories();
    adapter.isSaveFailing = true;

    keptViewModel.setAmount(50000);
    await keptViewModel.simpan();

    expect([for (final unsent in await store.load()) unsent.draft.total], [
      50000,
    ]);

    keptViewModel.setAmount(60000);
    await keptViewModel.simpan();

    expect([for (final unsent in await store.load()) unsent.draft.total], [
      60000,
    ]);
  });

  test('addingBoughtItemOnMasukClearsCategoryPriceAndItemId', () async {
    await viewModel.loadCategories();
    const boughtAir = Item(
      id: 'item-air-bought',
      name: 'Air Mineral',
      kind: ItemKind.dibeli,
      unit: 'botol',
      savedPrice: 2000,
      categoryId: 'cat-out-barang',
      trackStock: true,
    );

    viewModel.addSavedItem(boughtAir);

    final line = viewModel.lines.single;
    expect(line.itemName, 'Air Mineral');
    expect(line.unit, 'botol');
    expect(line.itemId, isNull);
    expect(line.categoryId, isNull);
    expect(line.unitPrice, isNull);
    expect(line.lineTotal, isNull);

    // After entering the sell price, buildDraft() uses Masuk's active category.
    viewModel.editLine(
      lineIndex: 0,
      edit: (edited) {
        edited
          ..quantity = '2'
          ..unitPrice = 4000
          ..lineTotal = 8000;
      },
    );
    final draft = viewModel.buildDraft();
    expect(draft.lines.single.categoryId, viewModel.categoryId);
    expect(draft.lines.single.itemId, isNull);
    expect(draft.total, 8000);
  });

  group('opened without signal (Q1 bug 2)', () {
    late StoreRepository storeRepository;
    late UnsentDraftsStore store;
    late KetikViewModel offlineViewModel;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      const secureStorage = FlutterSecureStorage();
      final apiClient = ApiClient(
        Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
      );
      storeRepository = StoreRepository(
        apiClient,
        secureStorage: secureStorage,
      );
      store = UnsentDraftsStore(secureStorage)..storeId = 'store-1';
      offlineViewModel = KetikViewModel(
        storeRepository: storeRepository,
        draftRepository: DraftRepository(apiClient),
        businessToday: '2026-11-16',
        unsentDraftsStore: store,
      );
    });

    test(
      'recordsOnTheCategoriesKeptFromLastTimeAndKeepsTheFailedSave',
      () async {
        await storeRepository.fetchCategories();
        adapter.isOffline = true;

        await offlineViewModel.loadCategories();
        offlineViewModel.setAmount(75000);
        await offlineViewModel.simpan();

        expect(offlineViewModel.categoryId, 'cat-1');
        expect(offlineViewModel.isMissingCategories, isFalse);
        expect(
          [for (final unsent in await store.load()) unsent.draft.total],
          [75000],
        );
      },
    );

    test('cobaLagiFetchesCategoriesThatNeverArrived', () async {
      adapter.isOffline = true;
      await offlineViewModel.loadCategories();
      offlineViewModel.setAmount(75000);

      expect(offlineViewModel.isMissingCategories, isTrue);
      expect(offlineViewModel.canSave, isFalse);

      adapter.isOffline = false;
      await offlineViewModel.loadCategories();

      expect(offlineViewModel.isMissingCategories, isFalse);
      expect(offlineViewModel.categoryId, 'cat-1');
      expect(offlineViewModel.canSave, isTrue);
    });
  });
}

String _nameOf(Object? categoryJson) =>
    (categoryJson! as Map<String, Object?>)['name']! as String;

class _KeyRecordingAdapter implements HttpClientAdapter {
  final MockApiAdapter _mock = MockApiAdapter(bodiesByRoute: mockBodiesByRoute);
  final List<String> saveKeys = [];
  bool isSaveFailing = false;

  /// Every request fails with no response, as on a phone without signal.
  bool isOffline = false;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    if (isOffline) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
      );
    }
    if (options.method == 'POST' && options.path.endsWith('/transactions')) {
      saveKeys.add(options.headers['Idempotency-Key'] as String);
      if (isSaveFailing) {
        throw DioException.connectionError(
          requestOptions: options,
          reason: 'offline',
        );
      }
    }
    return _mock.fetch(options, requestStream, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}
