import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/store_repository.dart';
import 'package:malas/main.dart';
import 'package:malas/model/item.dart';
import 'package:malas/view/settings/items_view.dart';
import 'package:malas/view/theme/lip.dart';
import 'package:malas/viewmodel/items_view_model.dart';
import 'package:provider/provider.dart';

class _RecordingStoreRepository extends StoreRepository {
  _RecordingStoreRepository() : super(buildApiClient(baseUrl: ''));

  final List<Map<String, Object?>> savedConversions = [];
  final List<String> deletedItemIds = [];
  final List<Item> _items = [
    const Item(
      id: 'item-aqua',
      name: 'Aqua',
      kind: ItemKind.dijual,
      unit: 'botol',
      savedPrice: 3000,
      categoryId: null,
      trackStock: true,
    ),
  ];
  final List<UnitConversion> _conversions = [];

  @override
  Future<List<Item>> fetchItems() async => List.of(_items);

  @override
  Future<void> deleteItem(String itemId) async => deletedItemIds.add(itemId);

  @override
  Future<List<UnitConversion>> fetchUnitConversions() async =>
      List.of(_conversions);

  @override
  Future<List<StockRow>> fetchStock() async => const [];

  @override
  Future<Item> createItem({
    required String name,
    required String? unit,
    required int? savedPrice,
    ItemKind kind = ItemKind.dijual,
    bool? trackStock,
  }) async {
    final created = Item(
      id: 'item-${_items.length + 1}',
      name: name,
      kind: kind,
      unit: unit,
      savedPrice: savedPrice,
      categoryId: null,
      trackStock: trackStock ?? true,
    );
    _items.add(created);
    return created;
  }

  @override
  Future<void> updateItem({
    required String itemId,
    required String name,
    required String? unit,
    required int? savedPrice,
    bool? trackStock,
  }) async {
    final index = _items.indexWhere((i) => i.id == itemId);
    final old = _items[index];
    _items[index] = Item(
      id: old.id,
      name: name,
      kind: old.kind,
      unit: unit,
      savedPrice: savedPrice,
      categoryId: old.categoryId,
      trackStock: trackStock ?? old.trackStock,
    );
  }

  @override
  Future<UnitConversion> saveUnitConversion({
    required String itemName,
    required String unitName,
    required double multiplier,
    String? baseUnit,
    int? sellPrice,
    int? buyPrice,
  }) async {
    savedConversions.add({
      'itemName': itemName,
      'unitName': unitName,
      'multiplier': multiplier,
      'baseUnit': baseUnit,
      'sellPrice': sellPrice,
      'buyPrice': buyPrice,
    });
    final saved = UnitConversion(
      id: 'conv-${_conversions.length + 1}',
      normalisedItemName: itemName.toLowerCase(),
      unitName: unitName,
      multiplier: multiplier,
      baseUnit: baseUnit,
      sellPrice: sellPrice,
      buyPrice: buyPrice,
    );
    _conversions.removeWhere(
      (c) =>
          c.normalisedItemName == saved.normalisedItemName &&
          c.unitName == saved.unitName,
    );
    _conversions.add(saved);
    return saved;
  }
}

void main() {
  testWidgets(
    'simpanPersistsPendingUnitConversionWithSelectedBaseUnit',
    (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.6;
      addTearDown(tester.view.reset);

      final repository = _RecordingStoreRepository();
      final viewModel = ItemsViewModel(storeRepository: repository);
      await viewModel.load();

      await tester.pumpWidget(
        MaterialApp(
          home: ChangeNotifierProvider.value(
            value: viewModel,
            child: const ItemsView(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Open existing item Aqua (Satuan dasar: botol).
      await tester.tap(find.text('Aqua'));
      await tester.pumpAndSettle();

      // Multiplier label reflects the item's base unit ("Isi (botol)"), not hardcoded pcs.
      expect(find.text('Isi (botol)'), findsOneWidget);
      expect(find.text('Isi (pcs)'), findsNothing);

      // Fill Satuan + Isi + prices and tap Simpan directly without tapping Tambah satuan first.
      await tester.enterText(
        find.widgetWithText(TextField, 'Satuan'),
        'dos',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Isi (botol)'),
        '6',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Harga jual'),
        '18000',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Harga beli'),
        '15000',
      );

      await tester.ensureVisible(find.widgetWithText(LipButton, 'Simpan'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(LipButton, 'Simpan'));
      await tester.pumpAndSettle();

      expect(repository.savedConversions.length, 1);
      expect(repository.savedConversions.first['baseUnit'], 'botol');
      expect(repository.savedConversions.first['unitName'], 'dos');
      expect(repository.savedConversions.first['multiplier'], 6.0);
      expect(repository.savedConversions.first['sellPrice'], 18000);
      expect(repository.savedConversions.first['buyPrice'], 15000);

      // Reopen Aqua, confirm "1 dos = 6 botol" is displayed, and tap it to edit.
      await tester.tap(find.text('Aqua'));
      await tester.pumpAndSettle();
      expect(find.text('1 dos = 6 botol'), findsOneWidget);

      await tester.tap(find.text('1 dos = 6 botol'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.widgetWithText(TextField, 'Satuan'))
            .controller
            ?.text,
        'dos',
      );
      expect(
        tester
            .widget<TextField>(find.widgetWithText(TextField, 'Isi (botol)'))
            .controller
            ?.text,
        '6',
      );
    },
  );

  testWidgets('asksBeforeDeletingAnItemBecauseOldEntriesLoseItsName', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.6;
    addTearDown(tester.view.reset);

    final repository = _RecordingStoreRepository();
    final viewModel = ItemsViewModel(storeRepository: repository);
    await viewModel.load();
    await tester.pumpWidget(
      MaterialApp(
        home: ChangeNotifierProvider.value(
          value: viewModel,
          child: const ItemsView(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Aqua'));
    await tester.pumpAndSettle();

    Future<void> tapDelete() async {
      await tester.ensureVisible(find.text('Hapus barang'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Hapus barang'));
      await tester.pumpAndSettle();
    }

    await tapDelete();
    expect(find.text('Hapus Aqua?'), findsOneWidget);
    expect(
      find.text('Nama "Aqua" juga hilang dari catatan lama.'),
      findsOneWidget,
    );
    await tester.tap(find.text('Batal').last);
    await tester.pumpAndSettle();
    expect(find.text('Hapus Aqua?'), findsNothing);
    expect(repository.deletedItemIds, isEmpty);

    await tapDelete();
    await tester.tap(find.widgetWithText(LipButton, 'Hapus'));
    await tester.pumpAndSettle();
    expect(repository.deletedItemIds, ['item-aqua']);
    expect(find.text('Aqua'), findsNothing);
  });
}
