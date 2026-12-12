/// Money in (Masuk) or money out (Keluar).
enum Direction {
  masuk('IN'),
  keluar('OUT');

  const Direction(this.wireValue);

  /// How the backend writes it.
  final String wireValue;

  static Direction fromWire(String wireValue) {
    return Direction.values.firstWhere(
      (direction) => direction.wireValue == wireValue,
      orElse: () => throw FormatException('Unknown direction: $wireValue'),
    );
  }
}

/// An item, category or person as list responses embed it: id and name.
class NamedRef {
  const NamedRef({required this.id, required this.name});

  factory NamedRef.fromJson(Map<String, Object?> json) {
    return NamedRef(id: json['id'] as String, name: json['name'] as String);
  }

  final String id;
  final String name;
}

class TransactionPayment {
  const TransactionPayment({
    required this.id,
    required this.date,
    required this.amount,
    required this.label,
  });

  factory TransactionPayment.fromJson(Map<String, Object?> json) {
    return TransactionPayment(
      id: json['id'] as String,
      date: json['date'] as String,
      amount: json['amount'] as int,
      label: json['label'] as String?,
    );
  }

  final String id;
  final String date;
  final int amount;
  final String? label;
}

/// A saved transaction as list and detail responses send it. `paid` and
/// `remaining` come from the server, so the app never adds up payments.
class Transaction {
  const Transaction({
    required this.id,
    required this.businessDate,
    required this.direction,
    required this.total,
    required this.paid,
    required this.remaining,
    required this.editCount,
    required this.hasRetur,
    required this.person,
    required this.lines,
    this.payments = const [],
    this.dueDate,
  });

  factory Transaction.fromJson(Map<String, Object?> json) {
    final personJson = json['person'] as Map<String, Object?>?;
    final linesJson = json['lines'] as List<Object?>;
    final paymentsJson = json['payments'] as List<Object?>?;
    return Transaction(
      id: json['id'] as String,
      businessDate: json['businessDate'] as String,
      direction: Direction.fromWire(json['direction'] as String),
      total: json['total'] as int,
      paid: json['paid'] as int,
      remaining: json['remaining'] as int,
      editCount: json['editCount'] as int,
      hasRetur: json['hasRetur'] as bool,
      person: personJson == null ? null : NamedRef.fromJson(personJson),
      lines: [
        for (final lineJson in linesJson)
          TransactionLine.fromJson(lineJson as Map<String, Object?>),
      ],
      payments: [
        if (paymentsJson != null)
          for (final paymentJson in paymentsJson)
            TransactionPayment.fromJson(paymentJson as Map<String, Object?>),
      ],
      dueDate: json['dueDate'] as String?,
    );
  }

  final String id;

  /// `YYYY-MM-DD`, kept as text so no time zone can move it.
  final String businessDate;
  final Direction direction;
  final int total;
  final int paid;

  /// Negative when overpaid: the extra is owed back (Kembalikan).
  final int remaining;
  final int editCount;
  final bool hasRetur;
  final NamedRef? person;
  final List<TransactionLine> lines;
  final List<TransactionPayment> payments;

  /// `YYYY-MM-DD` when a Piutang or Utang has one (§7.4).
  final String? dueDate;

  bool get isFullyPaid => remaining <= 0;

  /// Paid more than the total: the extra is owed back (§4.1).
  bool get isKembalikan => remaining < 0;
}

class TransactionLine {
  const TransactionLine({
    required this.id,
    required this.item,
    required this.category,
    required this.quantity,
    required this.unit,
    required this.unitPrice,
    required this.lineTotal,
    required this.discount,
  });

  factory TransactionLine.fromJson(Map<String, Object?> json) {
    final itemJson = json['item'] as Map<String, Object?>?;
    final categoryJson = json['category'] as Map<String, Object?>?;
    return TransactionLine(
      id: json['id'] as String,
      item: itemJson == null ? null : NamedRef.fromJson(itemJson),
      category: categoryJson == null ? null : NamedRef.fromJson(categoryJson),
      quantity: json['quantity'] as String?,
      unit: json['unit'] as String?,
      unitPrice: json['unitPrice'] as int?,
      lineTotal: json['lineTotal'] as int,
      discount: json['discount'] as int,
    );
  }

  final String id;

  /// Null on a bare amount ("Omzet hari ini 1,2 juta").
  final NamedRef? item;
  final NamedRef? category;

  /// A decimal string such as "0.5", never a double, so it can't round.
  final String? quantity;
  final String? unit;
  final int? unitPrice;
  final int lineTotal;
  final int discount;
}

/// One Ubah of an entry: when it happened and the entry as it was before
/// (`GET /transactions/:id/history`, newest first).
class EditRecord {
  const EditRecord({
    required this.at,
    required this.previousBusinessDate,
    required this.previousTotal,
  });

  factory EditRecord.fromJson(Map<String, Object?> json) {
    final previous = json['previous'] as Map<String, Object?>;
    return EditRecord(
      at: DateTime.parse(json['at'] as String),
      previousBusinessDate: previous['businessDate'] as String,
      previousTotal: previous['total'] as int,
    );
  }

  /// UTC, as the server sends it.
  final DateTime at;
  final String previousBusinessDate;
  final int previousTotal;
}
