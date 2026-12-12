import 'dart:async';

// Flutter's foundation has its own Category annotation.
import 'package:flutter/foundation.dart' hide Category;

import '../data/api_client.dart';
import '../data/draft_repository.dart';
import '../data/store_repository.dart';
import '../data/unsent_drafts_store.dart';
import '../model/category.dart';
import '../model/draft.dart';
import '../model/item.dart';
import '../model/transaction.dart';
import 'draft_view_model.dart';

/// How a typed entry was paid. Belum bayar saves no payment, so the entry
/// becomes Piutang (Masuk) or Utang (Keluar).
enum PaymentChoice {
  tunai('cash', 'Tunai'),
  transfer('transfer', 'Transfer'),
  qris('qris', 'QRIS'),
  belumBayar(null, 'Belum bayar');

  const PaymentChoice(this.wireLabel, this.label);

  final String? wireLabel;
  final String label;
}

/// Ketik (spec §7.2, §8.3): Masuk or Keluar, then either a quick amount and a
/// category, or item lines picked from the store's items or typed new, with
/// how it was paid, who and when. It never calls the AI (§5.7).
class KetikViewModel extends ChangeNotifier {
  KetikViewModel({
    required this._storeRepository,
    required this._draftRepository,
    required this._businessToday,
    this._unsentDraftsStore,
  });

  final StoreRepository _storeRepository;
  final DraftRepository _draftRepository;
  final String _businessToday;

  /// Keeps a failed save on the phone (#25). Null when it need not be kept.
  final UnsentDraftsStore? _unsentDraftsStore;

  List<Category> _categories = const [];
  List<Item> _items = const [];
  Direction _direction = Direction.masuk;
  int? _amount;
  String? _categoryId;
  final List<DraftLine> _lines = [];
  String? _paymentLabel = 'cash';
  String? _personName;

  /// Null is today, so the server resolves it as it does for the quick amount.
  String? _businessDate;
  bool _isLoading = false;
  String? _errorMessage;

  /// Kept across a failed save, so Coba lagi reuses its Idempotency-Key.
  /// Any change to the entry drops it, because that is a different save.
  DraftViewModel? _pendingSave;
  bool _isSaved = false;

  Direction get direction => _direction;
  int? get amount => _amount;
  String? get categoryId => _categoryId;
  List<DraftLine> get lines => List.unmodifiable(_lines);
  String? get paymentLabel => _paymentLabel;
  PaymentChoice get payment {
    final label = _paymentLabel?.toLowerCase();
    if (label == null) return PaymentChoice.belumBayar;
    if (label == 'transfer') return PaymentChoice.transfer;
    if (label == 'qris') return PaymentChoice.qris;
    return PaymentChoice.tunai;
  }
  String? get personName => _personName;
  String? get businessDate => _businessDate;
  String get businessToday => _businessToday;
  String get businessYesterday => addDaysToDate(_businessToday, -1);
  bool get isLoading => _isLoading;
  String? get errorMessage => _errorMessage;

  /// True once the save went through; the caller shows the Tersimpan toast.
  bool get isSaved => _isSaved;

  List<Category> get categoriesForDirection => [
    for (final category in _categories)
      if (category.direction == _direction) category,
  ];

  /// All store items, unified across Masuk and Keluar (deduplicated by name,
  /// preferring the item matching the current direction if duplicates exist).
  List<Item> get itemsForDirection {
    final wantedKind = _direction == Direction.masuk
        ? ItemKind.dijual
        : ItemKind.dibeli;
    final byName = <String, Item>{};
    for (final item in _items) {
      final key = item.name.trim().toLowerCase();
      final existing = byName[key];
      if (existing == null || item.kind == wantedKind) {
        byName[key] = item;
      }
    }
    return byName.values.toList();
  }

  bool get hasLines => _lines.isNotEmpty;

  /// Closing the screen would lose the entry. A failed save is kept on the
  /// phone, so that one isn't lost.
  bool get isLostOnClosing =>
      !_isSaved && _pendingSave == null && (hasLines || (_amount ?? 0) > 0);

  /// Item lines add up their totals; without lines it is the quick amount.
  int get total => hasLines
      ? _lines.fold(0, (sum, line) => sum + (line.lineTotal ?? 0))
      : _amount ?? 0;

  bool get canSave =>
      !_isLoading &&
      total > 0 &&
      _categoryId != null &&
      _lines.every((line) => line.lineTotal != null);

  /// Opened without signal on a phone that never fetched them: Coba lagi
  /// fetches the categories instead of saving.
  bool get isMissingCategories => _categories.isEmpty && _errorMessage != null;

  Future<void> loadCategories() async {
    _isLoading = true;
    _errorMessage = null;
    notifyListeners();
    try {
      _categories = await _storeRepository.fetchCategories();
      _categoryId = _defaultCategoryId();
      _items = await _fetchItemsOrNone();
    } on ApiException catch (error) {
      _errorMessage = error.message;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void selectDirection(Direction direction) {
    if (direction == _direction) return;
    _direction = direction;
    _categoryId = _defaultCategoryId();
    // Sold items do not belong on a Keluar entry, or bought ones on Masuk.
    _lines.clear();
    _dropPendingSave();
    notifyListeners();
  }

  /// A saved item comes with its unit, its last price and its category when it
  /// belongs to the current direction. For an item saved on the opposite side
  /// (e.g. a BOUGHT item picked on Masuk), keep only name and unit so the
  /// server creates/matches the same-side item and uses the active category.
  void addSavedItem(Item item) {
    final wantedKind = _direction == Direction.masuk
        ? ItemKind.dijual
        : ItemKind.dibeli;
    final isSameKind = item.kind == wantedKind;
    _addLine(
      DraftLine(
        itemId: isSameKind ? item.id : null,
        itemName: titleCaseWords(item.name),
        categoryId: isSameKind ? _categoryForDirection(item.categoryId) : null,
        quantity: '1',
        unit: item.unit,
        unitPrice: isSameKind ? item.savedPrice : null,
        lineTotal: isSameKind ? item.savedPrice : null,
      ),
    );
  }

  /// A name the store has not saved yet; the server adds it on Simpan.
  void addNewItem(String name) {
    final itemName = titleCaseWords(name);
    if (itemName == null) return;
    _addLine(
      DraftLine(
        itemId: null,
        itemName: itemName,
        categoryId: null,
        quantity: '1',
        unit: null,
        unitPrice: null,
        lineTotal: null,
      ),
    );
  }

  void editLine({
    required int lineIndex,
    required void Function(DraftLine line) edit,
  }) {
    edit(_lines[lineIndex]);
    _dropPendingSave();
    notifyListeners();
  }

  void removeLine(int lineIndex) {
    _lines.removeAt(lineIndex);
    _dropPendingSave();
    notifyListeners();
  }

  void selectPayment(PaymentChoice payment) {
    selectPaymentLabel(payment.wireLabel);
  }

  void selectPaymentLabel(String? label) {
    _paymentLabel = label;
    _dropPendingSave();
    notifyListeners();
  }

  void setPersonName(String text) {
    final trimmed = text.trim();
    _personName = trimmed.isEmpty ? null : trimmed;
    _dropPendingSave();
    notifyListeners();
  }

  /// [businessDate] null is today.
  void selectDate(String? businessDate) {
    _businessDate = businessDate == _businessToday ? null : businessDate;
    _dropPendingSave();
    notifyListeners();
  }

  void setAmount(int? amount) {
    _amount = amount;
    _dropPendingSave();
    notifyListeners();
  }

  void selectCategory(String categoryId) {
    _categoryId = categoryId;
    _dropPendingSave();
    notifyListeners();
  }

  Future<void> simpan() async {
    if (!canSave) return;
    final pendingSave = _pendingSave ??= DraftViewModel(
      draftRepository: _draftRepository,
      businessToday: _businessToday,
      drafts: [buildDraft()],
      unsentDraftsStore: _unsentDraftsStore,
    );
    _isLoading = true;
    _errorMessage = null;
    notifyListeners();
    await pendingSave.simpan();
    _isLoading = false;
    _errorMessage = pendingSave.errorMessage;
    if (pendingSave.isAllSaved) _isSaved = true;
    notifyListeners();
  }

  @override
  void dispose() {
    _pendingSave?.dispose();
    super.dispose();
  }

  /// Without item lines it is one bare-amount line: "Omzet hari ini 1,2 juta"
  /// is a complete entry (§4.1). A line whose item has no category takes the
  /// chosen one.
  @visibleForTesting
  Draft buildDraft() {
    final total = this.total;
    final wireLabel = _paymentLabel;
    return Draft(
      businessDate: _businessDate,
      direction: _direction,
      total: total,
      personId: null,
      personName: _personName,
      dueDate: null,
      source: 'TYPED',
      inputId: null,
      note: null,
      lines: hasLines
          ? [
              for (final line in _lines)
                DraftLine(
                  itemId: line.itemId,
                  itemName: line.itemName,
                  categoryId: _categoryForDirection(line.categoryId) ?? _categoryId,
                  quantity: line.quantity,
                  unit: line.unit,
                  unitPrice: line.unitPrice,
                  lineTotal: line.lineTotal,
                ),
            ]
          : [
              DraftLine(
                itemId: null,
                itemName: null,
                categoryId: _categoryId,
                quantity: null,
                unit: null,
                unitPrice: null,
                lineTotal: total,
              ),
            ],
      payments: [
        if (wireLabel != null)
          DraftPayment(
            date: _businessDate ?? _businessToday,
            amount: total,
            label: wireLabel,
          ),
      ],
    );
  }

  void _addLine(DraftLine line) {
    _lines.add(line);
    _dropPendingSave();
    notifyListeners();
  }

  /// Ketik still records a quick amount without signal (§12), so a failed
  /// item list leaves only typed names instead of blocking the screen.
  Future<List<Item>> _fetchItemsOrNone() async {
    try {
      return await _storeRepository.fetchItems();
    } on ApiException {
      return const [];
    }
  }

  /// A changed entry is a different save with a new key, so the failed one
  /// kept on the phone goes too. Otherwise the next open would offer both.
  void _dropPendingSave() {
    final dropped = _pendingSave;
    _pendingSave = null;
    if (dropped != null) unawaited(dropped.forgetUnsent());
  }

  String? _categoryForDirection(String? candidateId) {
    if (candidateId == null) return null;
    for (final category in categoriesForDirection) {
      if (category.id == candidateId) return candidateId;
    }
    return null;
  }

  /// Picked by name, not position: the server sorts categories by name, which
  /// put Ambil pribadi, not counted in profit (§4.2), first for Keluar.
  String? _defaultCategoryId() {
    final candidates = categoriesForDirection;
    if (candidates.isEmpty) return null;
    final defaultName = _direction == Direction.masuk
        ? 'Penjualan'
        : 'Barang dagangan';
    final named = candidates.where((c) => c.name == defaultName);
    return (named.isEmpty ? candidates.first : named.first).id;
  }
}
