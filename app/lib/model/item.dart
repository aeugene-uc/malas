/// A thing sold or bought repeatedly, with a saved price and a unit (§4.1).
class Item {
  const Item({
    required this.id,
    required this.name,
    required this.kind,
    required this.unit,
    required this.savedPrice,
    required this.categoryId,
  });

  factory Item.fromJson(Map<String, Object?> json) {
    return Item(
      id: json['id'] as String,
      name: json['name'] as String,
      kind: ItemKind.fromWire(json['kind'] as String),
      unit: json['unit'] as String?,
      savedPrice: json['savedPrice'] as int?,
      categoryId: json['categoryId'] as String?,
    );
  }

  final String id;
  final String name;
  final ItemKind kind;
  final String? unit;

  /// The last price used, in rupiah. Null saves flagged "harga belum ada".
  final int? savedPrice;

  /// Null when the owner never set one; the entry then takes the default.
  final String? categoryId;
}

enum ItemKind {
  dijual('SOLD', 'Dijual'),
  dibeli('BOUGHT', 'Dibeli');

  const ItemKind(this.wireValue, this.label);

  final String wireValue;
  final String label;

  static ItemKind fromWire(String wireValue) {
    return values.firstWhere(
      (kind) => kind.wireValue == wireValue,
      orElse: () => throw FormatException('Unknown item kind: $wireValue'),
    );
  }
}

/// The fixed unit list of §4.1.
const List<String> units = [
  'pcs',
  'porsi',
  'kg',
  'liter',
  'lembar',
  'jam',
  'malam',
  'bulan',
  'paket',
];

/// A unit on an item with its piece multiplier and separate sell/buy prices
/// (e.g. 1 dus = 6 pcs, Jual Rp 20.000, Beli Rp 18.000).
class UnitConversion {
  const UnitConversion({
    required this.id,
    required this.normalisedItemName,
    required this.unitName,
    required this.multiplier,
    required this.baseUnit,
    required this.sellPrice,
    required this.buyPrice,
  });

  factory UnitConversion.fromJson(Map<String, Object?> json) {
    return UnitConversion(
      id: json['id'] as String,
      normalisedItemName: json['normalisedItemName'] as String,
      unitName: json['unitName'] as String,
      multiplier: (json['multiplier'] as num).toDouble(),
      baseUnit: json['baseUnit'] as String?,
      sellPrice: (json['sellPrice'] ?? json['savedPrice']) as int?,
      buyPrice: json['buyPrice'] as int?,
    );
  }

  final String id;
  final String normalisedItemName;
  final String unitName;
  final double multiplier;
  final String? baseUnit;
  final int? sellPrice;
  final int? buyPrice;

  int? get savedPrice => sellPrice;
}
