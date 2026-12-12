import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/store_repository.dart';
import 'package:malas/model/account.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/model/item.dart';
import 'package:malas/viewmodel/items_view_model.dart';
import 'package:malas/viewmodel/settings_view_model.dart';

import '../support/recording_adapter.dart';

void main() {
  late RecordingAdapter adapter;
  late ApiClient apiClient;

  final account = Account.fromJson(
    mockBodiesByRoute['GET /auth/me']! as Map<String, Object?>,
  );

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    adapter = RecordingAdapter(bodiesByRoute: mockBodiesByRoute);
    apiClient = ApiClient(
      Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
    );
  });

  SettingsViewModel buildSettings() => SettingsViewModel(
    account: account,
    storeRepository: StoreRepository(apiClient),
  );

  test('startsFromTheStoresSavedSettingsWithNothingToSave', () {
    final settings = buildSettings();

    expect(settings.closedDays, {DateTime.sunday});
    expect(settings.reminderTime, '20:00');
    expect(settings.hasChanges, isFalse);
  });

  test('anEditThatIsUndoneLeavesNothingToSave', () {
    final settings = buildSettings();

    settings.toggleClosedDay(DateTime.friday);
    expect(settings.hasChanges, isTrue);
    settings.toggleClosedDay(DateTime.friday);

    expect(settings.hasChanges, isFalse);
  });

  test('turningTheReminderBackOnKeepsTheSavedTime', () {
    final settings = buildSettings();

    settings.setReminderOn(false);
    expect(settings.reminderTime, isNull);
    settings.setReminderOn(true);

    expect(settings.reminderTime, '20:00');
  });

  test('simpanSendsTheEditedSettingsAndReturnsTheAccount', () async {
    final settings = buildSettings();

    settings.toggleClosedDay(DateTime.friday);
    settings.selectDayChangeHour(3);
    settings.setReminderOn(false);
    settings.setAlertsOn(false);
    final savedAccount = await settings.save();

    final patch = adapter.requests.firstWhere((r) => r.method == 'PATCH');
    expect(patch.data, {
      'businessTypes': ['MAKANAN_MINUMAN'],
      'closedDays': [5, 7],
      'paymentMethods': ['Tunai', 'Transfer', 'QRIS'],
      'dayChangeHour': 3,
      'reminderTime': null,
      'alertsOn': false,
    });
    expect(savedAccount!.store.closedDays, {DateTime.friday, DateTime.sunday});
    expect(savedAccount.store.dayChangeHour, 3);
    expect(savedAccount.store.reminderTime, isNull);
    expect(savedAccount.store.isAlertsOn, isFalse);
  });

  test('simpanKeepsTheNewReminderTimeForTheReminder', () async {
    final settings = buildSettings();

    settings.selectReminderTime('19:45');
    final savedAccount = await settings.save();

    expect(savedAccount!.store.reminderTime, '19:45');
    expect(savedAccount.store.name, 'Warung Bu Sari');
  });

  test('needsAtLeastOneJenisUsaha', () async {
    final settings = buildSettings();

    settings.toggleBusinessType(BusinessType.makananMinuman);
    final savedAccount = await settings.save();

    expect(savedAccount, isNull);
    expect(settings.errorMessage, 'Pilih jenis usaha');
    expect(adapter.requests, isEmpty);
  });

  group('items', () {
    ItemsViewModel buildItems() =>
        ItemsViewModel(storeRepository: StoreRepository(apiClient));

    AiReadResult heard(Map<String, Object?> line) => AiReadResult.fromJson({
      'inputId': 'input-1',
      'drafts': [
        {
          'direction': 'IN',
          'total': 0,
          'source': 'VOICE',
          'lines': [
            {
              'itemId': null,
              'categoryId': null,
              'unit': null,
              'unitPrice': null,
              'lineTotal': null,
              'quantity': null,
              ...line,
            },
          ],
          'payments': <Object>[],
        },
      ],
      'warnings': <Object>[],
    });

    test('aSpokenNewItemFillsItsNameUnitAndPricePerUnit', () async {
      final items = buildItems();
      await items.load();

      final prefill = items.prefillFrom(
        heard({'itemName': 'kopi susu', 'unit': 'gelas', 'unitPrice': 15000}),
      )!;

      expect(prefill.name, 'Kopi Susu');
      expect(prefill.savedItem, isNull);
      expect(prefill.unit, 'gelas');
      expect(prefill.price, 15000);
    });

    test('aSpokenSavedItemUpdatesItWhateverTheCase', () async {
      final items = buildItems();
      await items.load();

      final prefill = items.prefillFrom(
        heard({
          'itemName': 'NASI  GORENG',
          'quantity': '1',
          'lineTotal': 18000,
        }),
      )!;

      expect(prefill.savedItem?.name, 'Nasi goreng');
      expect(prefill.price, 18000);
    });

    test('aTotalForSeveralUnitsIsNoUnitPrice', () async {
      final items = buildItems();
      await items.load();

      final prefill = items.prefillFrom(
        heard({'itemName': 'es teh', 'quantity': '3', 'lineTotal': 15000}),
      )!;

      expect(prefill.price, isNull);
    });

    test('aSpokenPackSizeCarriesItsConversion', () async {
      final items = buildItems();
      await items.load();

      final prefill = items.prefillFrom(
        heard({
          'itemName': 'aqua',
          'unit': 'dos',
          'proposedUnitConversion': {
            'unit': 'dos',
            'equals': 6,
            'baseUnit': 'botol',
          },
        }),
      )!;

      expect(prefill.conversion?.unit, 'dos');
      expect(prefill.conversion?.equals, 6);
      expect(prefill.conversion?.baseUnit, 'botol');
    });

    test('nothingToFillWhenNoItemWasHeard', () async {
      final items = buildItems();
      await items.load();

      expect(items.prefillFrom(heard({'itemName': null})), isNull);
    });

    test('savesThePriceAsTypedWithThousandsDots', () async {
      final items = buildItems();
      await items.load();

      final isSaved = await items.saveItem(
        item: items.items[1],
        name: ' Es teh manis ',
        unit: 'pcs',
        priceText: '4.000',
      );

      expect(isSaved, isTrue);
      expect(adapter.lastRequest.data, {
        'name': 'Es Teh Manis',
        'unit': 'pcs',
        'savedPrice': 4000,
        'trackStock': true,
      });
      expect(items.items[1].name, 'Es Teh Manis');
    });

    test('editingOneItemLeavesTheOthersAsTheyWere', () async {
      final items = buildItems();
      await items.load();
      final gas = items.items.singleWhere((item) => item.name == 'Gas');

      await items.saveItem(
        item: gas,
        name: 'Gas 3 kg',
        unit: 'pcs',
        priceText: '22000',
      );

      Item named(String name) =>
          items.items.singleWhere((item) => item.name == name);
      expect(
        items.items.map((item) => item.name),
        unorderedEquals(['Nasi goreng', 'Es teh', 'Gas 3 Kg']),
      );
      expect(named('Gas 3 Kg').kind, ItemKind.dibeli);
      expect(named('Gas 3 Kg').savedPrice, 22000);
      expect(named('Es teh').savedPrice, 3000);
    });

    test('anEmptyPriceClearsIt', () async {
      final items = buildItems();
      await items.load();

      await items.saveItem(
        item: items.items.last,
        name: 'Gas',
        unit: null,
        priceText: '',
      );

      expect(
        (adapter.lastRequest.data as Map<String, Object?>)['savedPrice'],
        isNull,
      );
    });

    test('anItemNeedsAName', () async {
      final items = buildItems();
      await items.load();
      final requestCount = adapter.requests.length;

      final isSaved = await items.saveItem(
        item: items.items.first,
        name: ' ',
        unit: 'porsi',
        priceText: '15000',
      );

      expect(isSaved, isFalse);
      expect(items.errorMessage, 'Nama barang wajib diisi');
      expect(adapter.requests, hasLength(requestCount));
    });

    test('groupsItemsByWhetherTheyAreSoldOrBought', () async {
      final items = buildItems();
      await items.load();

      expect(
        items.items.where((item) => item.kind == ItemKind.dibeli).single.name,
        'Gas',
      );
    });
  });
}
