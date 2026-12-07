import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../model/account.dart';
import '../model/category.dart';
import '../model/item.dart';
import 'api_client.dart';

/// Settings (§6): the store's own fields, its items and its categories.
class StoreRepository {
  /// Without [secureStorage] nothing is kept on the phone.
  StoreRepository(this._apiClient, {this._secureStorage});

  /// Signing out deletes it, so the next account on the phone never offers
  /// this store's categories.
  static const String keptCategoriesKey = 'categories';

  final ApiClient _apiClient;
  final FlutterSecureStorage? _secureStorage;

  /// [reminderTime] null turns the evening reminder off.
  Future<void> saveSettings({
    required String storeId,
    required Set<BusinessType> businessTypes,
    required Set<int> closedDays,
    required int dayChangeHour,
    required String? reminderTime,
    required bool isAlertsOn,
    List<String>? paymentMethods,
  }) async {
    await _apiClient.patch(
      '/stores/$storeId',
      body: {
        'businessTypes': [for (final type in businessTypes) type.wireValue],
        'closedDays': [...closedDays]..sort(),
        'dayChangeHour': dayChangeHour,
        'reminderTime': reminderTime,
        'alertsOn': isAlertsOn,
        'paymentMethods': ?paymentMethods,
      },
    );
  }

  Future<Store> savePaymentMethods({
    required String storeId,
    required List<String> paymentMethods,
  }) async {
    final body =
        await _apiClient.patch(
              '/stores/$storeId',
              body: {'paymentMethods': paymentMethods},
            )
            as Map<String, Object?>;
    return Store.fromJson(body['store'] as Map<String, Object?>);
  }

  Future<List<StockRow>> fetchStock() async {
    final body = await _apiClient.get('/items/stock') as Map<String, Object?>;
    final rows = body['rows'] as List<Object?>? ?? const [];
    return [
      for (final row in rows) StockRow.fromJson(row as Map<String, Object?>),
    ];
  }

  Future<List<Item>> fetchItems() async {
    final body = await _apiClient.get('/items') as Map<String, Object?>;
    final itemsJson = body['items'] as List<Object?>;
    return [
      for (final itemJson in itemsJson)
        Item.fromJson(itemJson as Map<String, Object?>),
    ];
  }

  /// Without signal it answers with the categories last fetched on this
  /// phone, so Ketik still records an amount offline (§12) and a failed save
  /// is kept for Coba lagi (#25).
  Future<List<Category>> fetchCategories() async {
    final List<Object?> categoriesJson;
    try {
      final body = await _apiClient.get('/categories') as Map<String, Object?>;
      categoriesJson = body['categories'] as List<Object?>;
    } on ApiException catch (error) {
      final kept = error.isNetworkError
          ? await _secureStorage?.read(key: keptCategoriesKey)
          : null;
      if (kept == null) rethrow;
      return _readCategories(jsonDecode(kept) as List<Object?>);
    }
    await _secureStorage?.write(
      key: keptCategoriesKey,
      value: jsonEncode(categoriesJson),
    );
    return _readCategories(categoriesJson);
  }

  Future<Item> createItem({
    required String name,
    required String? unit,
    required int? savedPrice,
    ItemKind kind = ItemKind.dijual,
    bool? trackStock,
  }) async {
    final body =
        await _apiClient.post(
              '/items',
              body: {
                'name': name,
                'kind': kind.wireValue,
                'unit': unit,
                'savedPrice': savedPrice,
                'trackStock': ?trackStock,
              },
            )
            as Map<String, Object?>;
    return Item.fromJson(body['item'] as Map<String, Object?>);
  }

  Future<void> updateItem({
    required String itemId,
    required String name,
    required String? unit,
    required int? savedPrice,
    bool? trackStock,
  }) async {
    await _apiClient.patch(
      '/items/$itemId',
      body: {
        'name': name,
        'unit': unit,
        'savedPrice': savedPrice,
        'trackStock': ?trackStock,
      },
    );
  }

  Future<void> deleteItem(String itemId) async {
    await _apiClient.delete('/items/$itemId');
  }

  Future<List<UnitConversion>> fetchUnitConversions() async {
    final body =
        await _apiClient.get('/unit-conversions') as Map<String, Object?>;
    final list = body['unitConversions'] as List<Object?>? ?? const [];
    return [
      for (final row in list)
        UnitConversion.fromJson(row as Map<String, Object?>),
    ];
  }

  Future<UnitConversion> saveUnitConversion({
    required String itemName,
    required String unitName,
    required double multiplier,
    String baseUnit = 'pcs',
    int? sellPrice,
    int? buyPrice,
  }) async {
    final body =
        await _apiClient.post(
              '/unit-conversions',
              body: {
                'itemName': itemName,
                'unitName': unitName,
                'multiplier': multiplier,
                'baseUnit': baseUnit,
                'sellPrice': sellPrice,
                'buyPrice': buyPrice,
              },
            )
            as Map<String, Object?>;
    return UnitConversion.fromJson(
      body['unitConversion'] as Map<String, Object?>,
    );
  }

  Future<void> deleteUnitConversion(String conversionId) async {
    await _apiClient.delete('/unit-conversions/$conversionId');
  }
}

List<Category> _readCategories(List<Object?> categoriesJson) {
  return [
    for (final categoryJson in categoriesJson)
      Category.fromJson(categoryJson as Map<String, Object?>),
  ];
}
