import 'transaction.dart';

/// What a Foto shows, as `POST /ai/read` names it (§7.2).
enum PhotoKind {
  nota('PHOTO'),
  bukuCatatan('NOTEBOOK');

  const PhotoKind(this.wireValue);

  final String wireValue;
}

/// Bicara and Foto show this instead of a draft screen with nothing on it.
const nothingReadMessage = 'Tidak ada barang atau harga yang terbaca';

/// What `POST /ai/read` returns: one voice note can hold several
/// transactions, so it comes back as several drafts.
class AiReadResult {
  const AiReadResult({
    required this.inputId,
    required this.drafts,
    required this.warnings,
    this.clarifications = const [],
  });

  factory AiReadResult.fromJson(Map<String, Object?> json) {
    final draftsJson = json['drafts'] as List<Object?>;
    final warningsJson = json['warnings'] as List<Object?>? ?? const [];
    final clarificationsJson =
        json['clarifications'] as List<Object?>? ?? const [];
    return AiReadResult(
      inputId: json['inputId'] as String?,
      drafts: [
        for (final draftJson in draftsJson)
          Draft.fromJson(draftJson as Map<String, Object?>),
      ],
      warnings: [
        for (final warningJson in warningsJson)
          ReadWarning.fromJson(warningJson as Map<String, Object?>),
      ],
      clarifications: [
        for (final clarificationJson in clarificationsJson)
          ?ReadClarification.fromJson(
            clarificationJson as Map<String, Object?>,
          ),
      ],
    );
  }

  final String? inputId;
  final List<Draft> drafts;
  final List<ReadWarning> warnings;

  /// Questions the AI asks when a line is ambiguous; the owner answers by
  /// tapping an option.
  final List<ReadClarification> clarifications;
}

/// What a clarification asks about.
enum ClarificationField {
  direction('direction'),
  payment('payment'),
  category('category'),
  itemName('itemName'),
  lineTotal('lineTotal'),
  unitConversion('unitConversion'),
  priceTarget('priceTarget');

  const ClarificationField(this.wireValue);

  final String wireValue;
}

/// A multiple-choice question about one draft line.
class ReadClarification {
  const ReadClarification({
    required this.draftIndex,
    required this.lineIndex,
    required this.field,
    required this.question,
    required this.options,
    this.isRupiahInput = false,
    this.amount,
  });

  /// Null for a field this app does not know yet, so a newer server never
  /// breaks the read; the question is just not shown.
  static ReadClarification? fromJson(Map<String, Object?> json) {
    final wireField = json['field'] as String;
    final field = ClarificationField.values
        .where((candidate) => candidate.wireValue == wireField)
        .firstOrNull;
    if (field == null) return null;
    final optionsJson = json['options'] as List<Object?>;
    return ReadClarification(
      draftIndex: json['draftIndex'] as int,
      lineIndex: json['lineIndex'] as int,
      field: field,
      question: json['question'] as String,
      options: [
        for (final optionJson in optionsJson)
          ClarificationOption.fromJson(optionJson as Map<String, Object?>),
      ],
      isRupiahInput: json['inputKind'] == 'rupiah',
      amount: json['amount'] as int?,
    );
  }

  final int draftIndex;
  final int lineIndex;
  final ClarificationField field;
  final String question;
  final List<ClarificationOption> options;

  /// The owner types the price instead of picking an option.
  final bool isRupiahInput;

  /// The price a [ClarificationField.priceTarget] question is about.
  final int? amount;

  /// A satuan/total question: the picked option also sets or clears the unit
  /// price. A Foto question about the total leaves the unit price it read.
  bool get asksUnitOrTotal =>
      field == ClarificationField.lineTotal &&
      options.any((option) => option.unitPrice != null);

  ReadClarification movedTo({
    required int draftIndex,
    required int lineIndex,
    List<ClarificationOption>? options,
  }) {
    return ReadClarification(
      draftIndex: draftIndex,
      lineIndex: lineIndex,
      field: field,
      question: question,
      options: options ?? this.options,
      isRupiahInput: isRupiahInput,
      amount: amount,
    );
  }
}

class ClarificationOption {
  const ClarificationOption({
    required this.label,
    required this.value,
    required this.categoryId,
    this.unitPrice,
    this.targetDraftIndex,
    this.targetLineIndex,
    this.baseUnit,
    this.itemId,
    this.lineTotal,
  });

  factory ClarificationOption.fromJson(Map<String, Object?> json) {
    return ClarificationOption(
      label: json['label'] as String,
      value: json['value'] as String,
      categoryId: json['categoryId'] as String?,
      unitPrice: json['unitPrice'] as int?,
      targetDraftIndex: json['targetDraftIndex'] as int?,
      targetLineIndex: json['targetLineIndex'] as int?,
      baseUnit: json['baseUnit'] as String?,
      itemId: json['itemId'] as String?,
      lineTotal: json['lineTotal'] as int?,
    );
  }

  final String label;

  /// "IN"/"OUT", "cash"/"qris"/"transfer"/"unpaid", a category name, an item
  /// name or whole rupiah digits, by the question's field.
  final String value;

  /// Set only on a category option the server matched to a store category.
  final String? categoryId;

  /// Set only on the option that reads the amount as the price of one unit.
  final int? unitPrice;

  /// The line a [ClarificationField.priceTarget] option stands for.
  final int? targetDraftIndex;
  final int? targetLineIndex;

  /// What a pack size counts in ("botol" in 24 botol).
  final String? baseUnit;

  /// The saved item an [ClarificationField.itemName] option stands for, and
  /// the line's total at that item's saved price when no price was said.
  final String? itemId;
  final int? lineTotal;

  ClarificationOption aimedAt({
    required int draftIndex,
    required int lineIndex,
  }) {
    return ClarificationOption(
      label: label,
      value: value,
      categoryId: categoryId,
      unitPrice: unitPrice,
      targetDraftIndex: draftIndex,
      targetLineIndex: lineIndex,
      baseUnit: baseUnit,
    );
  }
}

/// A flag on a draft or one of its lines. It never blocks Simpan (§5.4).
class ReadWarning {
  const ReadWarning({
    required this.code,
    required this.message,
    required this.draftIndex,
    required this.lineIndex,
  });

  factory ReadWarning.fromJson(Map<String, Object?> json) {
    return ReadWarning(
      code: json['code'] as String,
      message: json['message'] as String,
      draftIndex: json['draftIndex'] as int,
      lineIndex: json['lineIndex'] as int?,
    );
  }

  final String code;

  /// Written by the server in Indonesian; the chip shows it as it is.
  final String message;
  final int draftIndex;

  /// Null when the warning is about the whole draft.
  final int? lineIndex;
}

/// One transaction the owner is checking before Simpan. It is the
/// `POST /transactions` body, and the owner's edits change it in place.
class Draft {
  Draft({
    required this.businessDate,
    required this.direction,
    required this.total,
    required this.personId,
    required this.personName,
    required this.dueDate,
    required this.source,
    required this.inputId,
    required this.note,
    required this.lines,
    required this.payments,
    this.linkedTransactionId,
    this.paymentLabel,
  });

  factory Draft.fromJson(Map<String, Object?> json) {
    final linesJson = json['lines'] as List<Object?>;
    final paymentsJson = json['payments'] as List<Object?>;
    return Draft(
      businessDate: json['businessDate'] as String?,
      direction: Direction.fromWire(json['direction'] as String),
      total: json['total'] as int,
      personId: json['personId'] as String?,
      personName: json['personName'] as String?,
      dueDate: json['dueDate'] as String?,
      source: json['source'] as String,
      inputId: json['inputId'] as String?,
      note: json['note'] as String?,
      lines: [
        for (final lineJson in linesJson)
          DraftLine.fromJson(lineJson as Map<String, Object?>),
      ],
      payments: [
        for (final paymentJson in paymentsJson)
          DraftPayment.fromJson(paymentJson as Map<String, Object?>),
      ],
      linkedTransactionId: json['linkedTransactionId'] as String?,
      paymentLabel: json['paymentLabel'] as String?,
    );
  }

  /// Ubah: the saved entry, back on the draft screen (§8.4). The payment
  /// only shows Lunas or Sisa there; an edit keeps the entry's own payments.
  // shortcut: rows carry no note, so an edit clears one (the history keeps
  // it); send the note in the row if the app ever shows notes.
  factory Draft.fromTransaction(Transaction entry) {
    return Draft(
      businessDate: entry.businessDate,
      direction: entry.direction,
      total: entry.total,
      personId: entry.person?.id,
      personName: entry.person?.name,
      dueDate: entry.dueDate,
      source: 'TYPED',
      inputId: null,
      note: null,
      lines: [
        for (final line in entry.lines)
          DraftLine(
            itemId: line.item?.id,
            itemName: line.item?.name,
            categoryId: line.category?.id,
            categoryName: line.category?.name,
            quantity: line.quantity,
            unit: line.unit,
            unitPrice: line.unitPrice,
            lineTotal: line.lineTotal,
          ),
      ],
      payments: [
        if (entry.paid > 0)
          DraftPayment(
            date: entry.businessDate,
            amount: entry.paid,
            label: null,
          ),
      ],
    );
  }

  /// Null means Hari ini: the server resolves today from the store's
  /// timezone and day-change hour, so the app sends no date at all.
  String? businessDate;
  Direction direction;
  int total;
  String? personId;
  String? personName;
  String? dueDate;
  String source;
  String? inputId;
  String? note;
  final List<DraftLine> lines;
  final List<DraftPayment> payments;

  /// The entry a Retur (or a loan payment) belongs to (spec §4.2). Without it
  /// the server would save a Retur as a separate, unrelated entry.
  final String? linkedTransactionId;

  /// Moves the draft to another day. A payment made on the draft's old day
  /// moves with it, since "paid in full" means paid on the sale's own day.
  void moveToDate({
    required String? businessDate,
    required String businessToday,
  }) {
    final oldDay = this.businessDate ?? businessToday;
    final newDay = businessDate ?? businessToday;
    for (final payment in payments) {
      if (payment.date == oldDay) payment.date = newDay;
    }
    this.businessDate = businessDate;
  }

  /// How the owner said they were paid in full ("cash", "QRIS"), or null
  /// when they weren't. Read only while [payments] is empty; not sent back.
  String? paymentLabel;

  /// Keeps the provisional total in step after the owner edits a line, by
  /// the backend's draft rule: the sum of the line totals that are known.
  /// The server recomputes everything on Simpan; this is only what the owner
  /// sees meanwhile. A draft paid in full stays paid in full.
  void recomputeTotal({required String businessToday}) {
    final isPaidInFull =
        payments.length == 1 && payments.single.amount == total;
    total = lines.fold(0, (sum, line) => sum + (line.lineTotal ?? 0));
    if (isPaidInFull) {
      if (total <= 0) {
        payments.clear();
      } else {
        payments.single.amount = total;
      }
      return;
    }
    // A DP said with the order stays while prices are missing, also when it is
    // more than the lines priced so far.
    if (total <= 0) return;
    final hasEveryPrice = lines.every((line) => line.lineTotal != null);
    final paidSum = payments.fold(0, (sum, payment) => sum + payment.amount);
    if (hasEveryPrice && payments.length == 1 && paidSum > total) {
      payments.single.amount = total;
      return;
    }
    // A cash sale read with no price comes without a payment, since a
    // payment can't be Rp 0. Once the owner prices it, it is paid again.
    final label = paymentLabel;
    if (payments.isEmpty && total > 0 && label != null) {
      payments.add(
        DraftPayment(
          date: businessDate ?? businessToday,
          amount: total,
          label: label,
        ),
      );
    }
  }

  /// The owner's answer to a clarification about line [lineIndex].
  void answer({
    required ClarificationField field,
    required int lineIndex,
    required ClarificationOption option,
    required String businessToday,
  }) {
    final line = lines[lineIndex];
    switch (field) {
      case ClarificationField.direction:
        direction = option.value == 'OUT' ? Direction.keluar : Direction.masuk;
        // A category belongs to one direction; null lets the server use the
        // item's category or the direction's default.
        for (final otherLine in lines) {
          otherLine
            ..categoryId = null
            ..categoryName = null;
        }
      case ClarificationField.payment:
        payments.clear();
        final isUnpaid = option.value == 'unpaid';
        paymentLabel = isUnpaid ? null : option.value;
        if (!isUnpaid && total > 0) {
          payments.add(
            DraftPayment(
              date: businessDate ?? businessToday,
              amount: total,
              label: option.value,
            ),
          );
        }
      case ClarificationField.category:
        final categoryId = option.categoryId;
        if (categoryId == null) return;
        line
          ..categoryId = categoryId
          ..categoryName = option.value;
      case ClarificationField.itemName:
        // A different name is a different item, as in Ubah baris.
        line
          ..itemName = titleCaseWords(option.value)
          ..itemId = option.itemId;
        if (option.lineTotal case final lineTotal?) {
          line
            ..unitPrice = option.unitPrice
            ..lineTotal = lineTotal;
          recomputeTotal(businessToday: businessToday);
        }
      case ClarificationField.lineTotal:
        final lineTotal = int.tryParse(option.value);
        if (lineTotal == null) return;
        line.lineTotal = lineTotal;
        recomputeTotal(businessToday: businessToday);
      case ClarificationField.unitConversion:
        final multiplier = double.tryParse(option.value);
        if (multiplier == null || multiplier <= 0) return;
        line
          ..unitMultiplier = multiplier
          ..unitBaseUnit = option.baseUnit;
      case ClarificationField.priceTarget:
        // It is about another line, so DraftViewModel answers it.
        return;
    }
  }

  Map<String, Object?> toJson() {
    return {
      'businessDate': ?businessDate,
      'direction': direction.wireValue,
      'total': total,
      'personId': personId,
      'personName': personName,
      'dueDate': dueDate,
      'source': source,
      'inputId': inputId,
      'note': note,
      'lines': [for (final line in lines) line.toJson()],
      'payments': [for (final payment in payments) payment.toJson()],
      'linkedTransactionId': linkedTransactionId,
    };
  }
}

class DraftLine {
  DraftLine({
    required this.itemId,
    required this.itemName,
    required this.categoryId,
    this.categoryName,
    required this.quantity,
    required this.unit,
    required this.unitPrice,
    required this.lineTotal,
    this.unitMultiplier,
    this.unitBaseUnit,
    this.proposedUnitConversion,
    this.priceKind,
    this.sellPrice,
    this.sellUnit,
  });

  /// `categoryHint` is the model's guess and is not read: the server picks
  /// the category from the store's list and names it in `categoryName`.
  factory DraftLine.fromJson(Map<String, Object?> json) {
    return DraftLine(
      itemId: json['itemId'] as String?,
      itemName: titleCaseWords(json['itemName'] as String?),
      categoryId: json['categoryId'] as String?,
      categoryName: json['categoryName'] as String?,
      quantity: json['quantity'] as String?,
      unit: json['unit'] as String?,
      unitPrice: json['unitPrice'] as int?,
      lineTotal: json['lineTotal'] as int?,
      unitMultiplier: (json['unitMultiplier'] as num?)?.toDouble(),
      unitBaseUnit: json['unitBaseUnit'] as String?,
      proposedUnitConversion: switch (json['proposedUnitConversion']) {
        final Map<String, Object?> proposal => ProposedUnitConversion.fromJson(
          proposal,
        ),
        _ => null,
      },
      priceKind: PriceKind.fromJson(json['priceKind']),
      sellPrice: json['sellPrice'] as int?,
      sellUnit: json['sellUnit'] as String?,
    );
  }

  String? itemId;
  String? itemName;
  String? categoryId;

  /// Shown on the line only; `categoryId` is what saves. Not sent back,
  /// since `POST /transactions` doesn't take it.
  // shortcut: a draft kept on the phone after a failed Simpan reopens
  // without it; keep it in UnsentDraftsStore if that matters to owners.
  String? categoryName;

  /// A decimal string such as "0.5", or null on a bare amount.
  String? quantity;
  String? unit;
  int? unitPrice;

  /// Null when neither the owner's words nor the saved item gave a price.
  /// Simpan stays off until the owner types one (F17).
  int? lineTotal;

  /// Base units per pack/bundle (e.g. 6 pcs per dus), set when the owner
  /// answers a unitConversion clarification and persisted on Simpan.
  double? unitMultiplier;

  /// What [unitMultiplier] counts in ("botol" in 1 dos = 6 botol); the
  /// server stores pcs when it is absent.
  String? unitBaseUnit;

  /// A pack size the AI heard ("1 dos isi 6 botol") for the owner to accept.
  /// Not sent back: accepting it sets [unit] and [unitMultiplier].
  ProposedUnitConversion? proposedUnitConversion;

  /// Set only when the owner said "harga jual" or "harga beli"; the server
  /// otherwise reads the price by the entry's direction.
  PriceKind? priceKind;

  /// A selling price said on a purchase ("beli kopi 10 ribu, jualnya 15
  /// ribu"), saved to the item's harga jual on Simpan.
  int? sellPrice;

  /// What [sellPrice] is for when it is not [unit]: bought per dus, sold per
  /// botol.
  String? sellUnit;

  /// The price the owner typed for "Berapa harga per gelas?". Below one unit
  /// (0.5 kg) the question asks for the whole line, so it is the total.
  void setTypedPrice(int price) {
    final count = double.tryParse(quantity ?? '') ?? 0;
    final isPerUnit = count >= 1;
    unitPrice = isPerUnit ? price : null;
    lineTotal = isPerUnit
        ? multiplyQuantity(quantity: quantity, unitPrice: price)
        : price;
  }

  /// An item the store has not sold or bought before; Simpan adds it.
  bool get isNewItem => itemId == null && itemName != null;

  Map<String, Object?> toJson() {
    return {
      'itemId': itemId,
      'itemName': itemName,
      'categoryId': categoryId,
      'quantity': quantity,
      'unit': unit,
      'unitPrice': unitPrice,
      'lineTotal': lineTotal,
      'unitMultiplier': ?unitMultiplier,
      'priceKind': ?priceKind?.json,
      'sellPrice': ?sellPrice,
      'sellUnit': ?sellUnit,
      'unitBaseUnit': ?unitBaseUnit,
    };
  }
}

enum PriceKind {
  sell('SELL'),
  buy('BUY');

  const PriceKind(this.json);

  final String json;

  static PriceKind? fromJson(Object? json) =>
      values.where((kind) => kind.json == json).firstOrNull;
}

/// `{unit: "dos", equals: 6, baseUnit: "botol"}`: 1 dos holds 6 botol.
class ProposedUnitConversion {
  const ProposedUnitConversion({
    required this.unit,
    required this.equals,
    required this.baseUnit,
  });

  factory ProposedUnitConversion.fromJson(Map<String, Object?> json) {
    return ProposedUnitConversion(
      unit: json['unit'] as String,
      equals: (json['equals'] as num).toDouble(),
      baseUnit: json['baseUnit'] as String,
    );
  }

  final String unit;
  final double equals;
  final String baseUnit;
}

class DraftPayment {
  DraftPayment({required this.date, required this.amount, required this.label});

  factory DraftPayment.fromJson(Map<String, Object?> json) {
    return DraftPayment(
      date: json['date'] as String,
      amount: json['amount'] as int,
      label: json['label'] as String?,
    );
  }

  String date;
  int amount;

  /// cash, QRIS, transfer and so on.
  String? label;

  Map<String, Object?> toJson() {
    return {'date': date, 'amount': amount, 'label': label};
  }
}

/// Quantity times unit price in whole rupiah, rounded as the server's
/// `multiplyQuantity` rounds (half up), so the owner sees what will save.
int? multiplyQuantity({required String? quantity, required int? unitPrice}) {
  if (quantity == null || unitPrice == null) return null;
  final parsedQuantity = double.tryParse(quantity);
  if (parsedQuantity == null || !parsedQuantity.isFinite) return null;
  final milli = (parsedQuantity * 1000 + 0.5).floor();
  return (milli * unitPrice / 1000 + 0.5).floor();
}

/// Capitalises the first letter of each word (including hyphenated words like
/// "coca-cola" -> "Coca-Cola") while keeping existing uppercase acronyms intact.
String? titleCaseWords(String? text) {
  if (text == null) return null;
  final trimmed = text.trim().replaceAll(RegExp(r'\s+'), ' ');
  if (trimmed.isEmpty) return null;
  return trimmed.replaceAllMapped(
    RegExp(r'(^|[\s-])(\p{L})', unicode: true),
    (match) => '${match.group(1)}${match.group(2)!.toUpperCase()}',
  );
}

/// The server's question for a line with no price (`missingPriceQuestion` in
/// `draftBuilder.ts`): above one unit the owner types the price of one unit.
String missingPriceQuestion(DraftLine line) {
  final itemText = line.itemName == null ? '' : ' ${line.itemName}';
  final quantity = line.quantity;
  if (quantity != null && (double.tryParse(quantity) ?? 0) > 1) {
    return 'Berapa harga per ${line.unit ?? 'satuan'}$itemText?';
  }
  if (quantity != null) {
    final quantityText = line.unit == null
        ? quantity
        : '$quantity ${line.unit}';
    return 'Berapa harga $quantityText$itemText?';
  }
  return line.itemName == null ? 'Berapa harganya?' : 'Berapa harga$itemText?';
}
