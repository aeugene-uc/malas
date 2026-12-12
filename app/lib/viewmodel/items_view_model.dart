import 'package:flutter/foundation.dart';

import '../data/api_client.dart';
import '../data/store_repository.dart';
import '../model/draft.dart';
import '../model/item.dart';

/// "Barang & Jasa" in Settings: rename, re-price, delete items, and
/// manage flexible bundle-to-pieces unit conversions (e.g. 1 dus = 6 pcs).
class ItemsViewModel extends ChangeNotifier {
  ItemsViewModel({required this._storeRepository});

  final StoreRepository _storeRepository;

  List<Item> _items = const [];
  List<UnitConversion> _unitConversions = const [];
  List<StockRow> _stockRows = const [];
  bool _isLoading = false;
  String? _errorMessage;

  /// Unified store items deduplicated by normalised name (preferring SOLD when
  /// both SOLD and BOUGHT rows exist for the same item name).
  List<Item> get items {
    final byName = <String, Item>{};
    for (final item in _items) {
      final key = _normalise(item.name);
      final existing = byName[key];
      if (existing == null ||
          (existing.kind != ItemKind.dijual && item.kind == ItemKind.dijual)) {
        byName[key] = item;
      }
    }
    return byName.values.toList()
      ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
  }
  List<UnitConversion> get unitConversions => _unitConversions;
  List<StockRow> get stockRows => _stockRows;
  bool get isLoading => _isLoading;
  String? get errorMessage => _errorMessage;

  StockRow? stockFor(Item item) {
    if (!item.trackStock) return null;
    final key = item.name.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    for (final row in _stockRows) {
      final rowKey = row.name.trim().toLowerCase().replaceAll(
        RegExp(r'\s+'),
        ' ',
      );
      if (rowKey == key) return row;
    }
    return null;
  }

  List<UnitConversion> conversionsFor(Item item) {
    final key = item.name.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    return [
      for (final conversion in _unitConversions)
        if (conversion.normalisedItemName == key) conversion,
    ];
  }

  /// The first line of a spoken entry ("kopi susu 15 ribu per gelas"), as
  /// the item sheet's starting values. Null when no item name was heard.
  ItemPrefill? prefillFrom(AiReadResult readResult) {
    final line = readResult.drafts.expand((draft) => draft.lines).firstOrNull;
    final name = line?.itemName;
    if (line == null || name == null) return null;
    final savedItem = _items
        .where((item) => _normalise(item.name) == _normalise(name))
        .firstOrNull;
    final isOneUnit = line.quantity == null || line.quantity == '1';
    return ItemPrefill(
      name: name,
      savedItem: savedItem,
      unit: line.unit,
      price: line.unitPrice ?? (isOneUnit ? line.lineTotal : null),
      conversion: line.proposedUnitConversion,
    );
  }

  void clearError() {
    if (_errorMessage == null) return;
    _errorMessage = null;
    notifyListeners();
  }

  Future<void> load() async {
    _isLoading = true;
    _errorMessage = null;
    notifyListeners();
    try {
      _items = await _storeRepository.fetchItems();
      try {
        _unitConversions = await _storeRepository.fetchUnitConversions();
      } on ApiException {
        _unitConversions = const [];
      }
      try {
        _stockRows = await _storeRepository.fetchStock();
      } on ApiException {
        _stockRows = const [];
      }
    } on ApiException catch (error) {
      _errorMessage = error.message;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// [priceText] is what the owner typed, digits only or empty. Returns
  /// false with [errorMessage] when the server refused.
  Future<bool> saveItem({
    required Item item,
    required String name,
    required String? unit,
    required String priceText,
    bool? trackStock,
  }) async {
    final formattedName = titleCaseWords(name);
    if (formattedName == null) {
      _errorMessage = 'Nama barang wajib diisi';
      notifyListeners();
      return false;
    }
    final digits = priceText.replaceAll(RegExp(r'[^0-9]'), '');
    final parsedPrice = digits.isEmpty ? null : int.tryParse(digits);
    if (digits.isNotEmpty && parsedPrice == null) {
      _errorMessage = 'Harga tidak valid';
      notifyListeners();
      return false;
    }
    final savedItem = Item(
      id: item.id,
      name: formattedName,
      kind: item.kind,
      unit: unit,
      savedPrice: parsedPrice,
      categoryId: item.categoryId,
      trackStock: trackStock ?? item.trackStock,
    );
    try {
      await _storeRepository.updateItem(
        itemId: savedItem.id,
        name: savedItem.name,
        unit: savedItem.unit,
        savedPrice: savedItem.savedPrice,
        trackStock: savedItem.trackStock,
      );
      _items = [
        for (final existingItem in _items)
          existingItem.id == item.id ? savedItem : existingItem,
      ];
      _errorMessage = null;
      return true;
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return false;
    } finally {
      notifyListeners();
    }
  }

  Future<bool> deleteItem(Item item) async {
    try {
      final key = _normalise(item.name);
      final matching = [
        for (final existing in _items)
          if (existing.id == item.id || _normalise(existing.name) == key)
            existing,
      ];
      for (final target in matching) {
        await _storeRepository.deleteItem(target.id);
      }
      final removedIds = {for (final target in matching) target.id};
      _items = [
        for (final existing in _items)
          if (!removedIds.contains(existing.id)) existing,
      ];
      _errorMessage = null;
      return true;
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return false;
    } finally {
      notifyListeners();
    }
  }

  Future<Item?> createItem({
    required String name,
    required String? unit,
    required String priceText,
    bool? trackStock,
  }) async {
    final formattedName = titleCaseWords(name);
    if (formattedName == null) {
      _errorMessage = 'Nama barang wajib diisi';
      notifyListeners();
      return null;
    }
    final digits = priceText.replaceAll(RegExp(r'[^0-9]'), '');
    final parsedPrice = digits.isEmpty ? null : int.tryParse(digits);
    if (digits.isNotEmpty && parsedPrice == null) {
      _errorMessage = 'Harga tidak valid';
      notifyListeners();
      return null;
    }
    try {
      final created = await _storeRepository.createItem(
        name: formattedName,
        unit: unit ?? 'pcs',
        savedPrice: parsedPrice,
        trackStock: trackStock,
      );
      _items = [..._items, created]
        ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
      _errorMessage = null;
      return created;
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return null;
    } finally {
      notifyListeners();
    }
  }

  Future<bool> saveUnitConversion({
    required String itemName,
    required String unitName,
    required String multiplierText,
    required String sellPriceText,
    required String buyPriceText,
    String baseUnit = 'pcs',
  }) async {
    final trimmedUnit = unitName.trim().toLowerCase();
    final trimmedBase = baseUnit.trim().isEmpty ? 'pcs' : baseUnit.trim().toLowerCase();
    final multiplier = double.tryParse(
      multiplierText.trim().replaceAll(',', '.'),
    );
    if (trimmedUnit.isEmpty || multiplier == null || multiplier <= 0) {
      _errorMessage = 'Isi nama satuan dan jumlah $trimmedBase';
      notifyListeners();
      return false;
    }
    final sellDigits = sellPriceText.replaceAll(RegExp(r'[^0-9]'), '');
    final buyDigits = buyPriceText.replaceAll(RegExp(r'[^0-9]'), '');
    final sellPrice = sellDigits.isEmpty ? null : int.tryParse(sellDigits);
    final buyPrice = buyDigits.isEmpty ? null : int.tryParse(buyDigits);
    try {
      final saved = await _storeRepository.saveUnitConversion(
        itemName: itemName,
        unitName: trimmedUnit,
        multiplier: multiplier,
        baseUnit: trimmedBase,
        sellPrice: sellPrice,
        buyPrice: buyPrice,
      );
      _unitConversions = [
        for (final existing in _unitConversions)
          if (existing.id != saved.id) existing,
        saved,
      ];
      _errorMessage = null;
      return true;
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return false;
    } finally {
      notifyListeners();
    }
  }

  Future<bool> deleteUnitConversion(String conversionId) async {
    try {
      await _storeRepository.deleteUnitConversion(conversionId);
      _unitConversions = [
        for (final existing in _unitConversions)
          if (existing.id != conversionId) existing,
      ];
      _errorMessage = null;
      return true;
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return false;
    } finally {
      notifyListeners();
    }
  }
}

/// What a spoken entry fills into the item sheet before the owner saves it.
class ItemPrefill {
  const ItemPrefill({
    required this.name,
    required this.savedItem,
    required this.unit,
    required this.price,
    required this.conversion,
  });

  final String name;

  /// The store's item with the same name, so the entry updates it.
  final Item? savedItem;
  final String? unit;
  final int? price;
  final ProposedUnitConversion? conversion;
}

String _normalise(String name) =>
    name.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
